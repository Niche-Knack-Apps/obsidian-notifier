/**
 * Rebuilding a conversation from the pages a post lists (SPEC §3).
 */

import { hostOf, normalizeAddress } from './addresses';
import type { RemotePage } from './page';

export const MENTION_LIMIT = 700;

export interface ReactionCount {
	emoji: string;
	count: number;
	/** Who reacted (author, else the host of their page), in address order. */
	authors: string[];
}

export interface ThreadComment {
	address: string;
	/** `comment`: has `inReplyTo`. `mention`: a page that only links the conversation. */
	kind: 'comment' | 'mention';
	author: string | null;
	title: string | null;
	date: number | null;
	/** The words to show. */
	words: string;
	/** `markdown` for Markdown pages, `text` for words taken from HTML pages. */
	format: 'markdown' | 'text';
	reactions: ReactionCount[];
	replies: ThreadComment[];
}

export interface Thread {
	/** Reactions to the post itself. */
	reactions: ReactionCount[];
	/** Comments on the post, each with its replies. */
	comments: ThreadComment[];
	/** How many listed addresses are kept (comments, mentions and reactions). */
	shown: number;
	/** How many listed addresses are left out: unreadable, or not part of this conversation. */
	leftOut: number;
}

const POST = '';

interface Kept {
	page: RemotePage;
	parent: string;
	kind: 'comment' | 'mention' | 'reaction';
}

/** The words of a comment: its body without the leading "Replying to" line. */
export function commentWords(body: string): string {
	const lines = body.replace(/\r\n?/g, '\n').split('\n');
	let i = 0;
	while (i < lines.length && (lines[i] ?? '').trim() === '') i++;
	if (i < lines.length && /^\s*replying to\b/i.test(lines[i] ?? '')) i++;
	return lines.slice(i).join('\n').trim();
}

function truncate(text: string, limit: number): string {
	const points = Array.from(text);
	if (points.length <= limit) return text;
	return `${points.slice(0, limit - 1).join('').trimEnd()}…`;
}

/** The words of a mention: the paragraph linking the conversation and what follows, up to 700 characters. */
export function mentionWords(page: RemotePage, linked: (address: string) => boolean): string {
	const start = page.blocks.findIndex((block) => block.links.some(linked));
	if (start < 0) return '';
	const text = page.blocks
		.slice(start)
		.map((block) => block.text)
		.join('\n\n');
	return truncate(text, MENTION_LIMIT);
}

function compareSiblings(a: { page: RemotePage }, b: { page: RemotePage }): number {
	const da = a.page.date;
	const db = b.page.date;
	if (da !== null && db !== null && da !== db) return da - db;
	if (da !== null && db === null) return -1;
	if (da === null && db !== null) return 1;
	return a.page.address < b.page.address ? -1 : a.page.address > b.page.address ? 1 : 0;
}

function countReactions(entries: Kept[]): ReactionCount[] {
	const byEmoji = new Map<string, Kept[]>();
	for (const entry of entries) {
		const emoji = entry.page.reaction ?? '';
		const list = byEmoji.get(emoji) ?? [];
		list.push(entry);
		byEmoji.set(emoji, list);
	}
	return Array.from(byEmoji.entries())
		.map(([emoji, list]) => ({
			emoji,
			count: list.length,
			authors: list
				.slice()
				.sort((a, b) => (a.page.address < b.page.address ? -1 : 1))
				.map((e) => e.page.author ?? hostOf(e.page.address)),
		}))
		.sort((a, b) => b.count - a.count || (a.emoji < b.emoji ? -1 : a.emoji > b.emoji ? 1 : 0));
}

/**
 * Builds the conversation under a post.
 *
 * @param postAddresses the post's address, then any other address that means the same page
 * @param pages the pages that could be read, in any order
 * @param listed how many distinct addresses the post lists (to count what is left out)
 */
export function buildThread(postAddresses: string[], pages: RemotePage[], listed = pages.length): Thread {
	const post = new Set(postAddresses.map((a) => normalizeAddress(a)).filter((a): a is string => a !== null));
	const byAddress = new Map<string, RemotePage>();
	for (const page of pages) {
		if (!post.has(page.address) && !byAddress.has(page.address)) byAddress.set(page.address, page);
	}

	// Steps 2 and 3: find parents and keep pages whose parent is the post or a kept
	// comment, round after round, until nothing more is kept. Each round only uses
	// what was kept before it, so the input order never matters.
	const kept = new Map<string, Kept>();
	const waiting = Array.from(byAddress.keys()).sort();
	let changed = true;
	while (changed) {
		changed = false;
		const parents = new Set(
			Array.from(kept.entries())
				.filter(([, entry]) => entry.kind !== 'reaction')
				.map(([address]) => address),
		);
		const found: Array<[string, Kept]> = [];
		for (const address of waiting) {
			const page = byAddress.get(address);
			if (!page) continue;
			let parent: string | null = null;
			let kind: Kept['kind'];
			if (page.inReplyTo !== null) {
				kind = page.reaction !== null ? 'reaction' : 'comment';
				if (post.has(page.inReplyTo)) parent = POST;
				else if (parents.has(page.inReplyTo)) parent = page.inReplyTo;
			} else {
				kind = 'mention';
				const links = page.blocks.flatMap((block) => block.links);
				if (links.some((link) => post.has(link))) parent = POST;
				else parent = links.find((link) => link !== address && parents.has(link)) ?? null;
			}
			if (parent !== null) found.push([address, { page, parent, kind }]);
		}
		for (const [address, entry] of found) {
			kept.set(address, entry);
			changed = true;
		}
		const done = new Set(found.map(([address]) => address));
		for (let i = waiting.length - 1; i >= 0; i--) {
			if (done.has(waiting[i] ?? '')) waiting.splice(i, 1);
		}
	}

	// Steps 4 to 6: the tree, siblings oldest first, reactions counted per parent.
	const children = new Map<string, Kept[]>();
	const reactions = new Map<string, Kept[]>();
	for (const entry of kept.values()) {
		const target = entry.kind === 'reaction' ? reactions : children;
		const list = target.get(entry.parent) ?? [];
		list.push(entry);
		target.set(entry.parent, list);
	}

	const build = (parent: string): ThreadComment[] =>
		(children.get(parent) ?? [])
			.slice()
			.sort(compareSiblings)
			.map((entry) => {
				const { page } = entry;
				const isMention = entry.kind === 'mention';
				const linked = (link: string): boolean => (entry.parent === POST ? post.has(link) : link === entry.parent);
				return {
					address: page.address,
					kind: isMention ? 'mention' : 'comment',
					author: page.author,
					title: page.title,
					date: page.date,
					words: isMention ? mentionWords(page, linked) : commentWords(page.body),
					format: page.format === 'html' ? 'text' : 'markdown',
					reactions: countReactions(reactions.get(page.address) ?? []),
					replies: build(page.address),
				};
			});

	return {
		reactions: countReactions(reactions.get(POST) ?? []),
		comments: build(POST),
		shown: kept.size,
		leftOut: Math.max(0, listed - kept.size),
	};
}
