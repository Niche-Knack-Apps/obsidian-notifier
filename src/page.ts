/**
 * Reading a page fetched from another site: its front matter (Markdown) or its
 * title and paragraphs (HTML), and the links in each paragraph, in order.
 */

import { normalizeAddress } from './addresses';
import { parseDate } from './dates';
import { parseFrontMatter, splitFrontMatter, stringField, type FrontMatter } from './frontmatter';
import { isValidReaction } from './reaction';

/** A paragraph of a page and the addresses it links, in document order. */
export interface Block {
	text: string;
	links: string[];
}

export interface RemotePage {
	/** The address the page was listed under, normalized. */
	address: string;
	format: 'markdown' | 'html';
	title: string | null;
	author: string | null;
	/** `pubDate` in milliseconds, or null. */
	date: number | null;
	/** `inReplyTo` resolved against the page's address, or null. */
	inReplyTo: string | null;
	/** A valid `reaction`, or null. */
	reaction: string | null;
	/** Markdown without front matter (Markdown pages) or the page's text (HTML pages). */
	body: string;
	blocks: Block[];
}

export function looksLikeHtml(text: string, contentType = ''): boolean {
	if (/html/i.test(contentType)) return true;
	if (/markdown|text\/plain/i.test(contentType)) return false;
	return /^\s*<(?:!doctype\s+html|html[\s>]|head[\s>]|body[\s>])/i.test(text.replace(/^\uFEFF/, ''));
}

const MD_LINK = /(!?)\[(?:[^\]\\]|\\.)*\]\(\s*(?:<([^>\n]*)>|([^)\s]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()[\]"'`]+)/gi;

/** The addresses a piece of Markdown links, in order, resolved against `base`. Images are not links. */
export function markdownLinks(text: string, base: string): string[] {
	const out: string[] = [];
	MD_LINK.lastIndex = 0;
	let m: RegExpExecArray | null;
	while ((m = MD_LINK.exec(text)) !== null) {
		if (m[1] === '!') continue;
		let raw = m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
		if (m[5]) raw = raw.replace(/[.,;:!?*_]+$/, '');
		const address = normalizeAddress(raw, base);
		if (address !== null) out.push(address);
	}
	return out;
}

/** Splits Markdown into paragraphs at blank lines. */
export function markdownBlocks(body: string, base: string): Block[] {
	return body
		.split(/\n[ \t]*\n/)
		.map((text) => text.trim())
		.filter((text) => text !== '')
		.map((text) => ({ text, links: markdownLinks(text, base) }));
}

const BLOCK_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, dd, dt, figcaption, td, th';

function collapse(text: string | null | undefined): string {
	return (text ?? '').replace(/\s+/g, ' ').trim();
}

function parseHtml(address: string, text: string): Omit<RemotePage, 'address' | 'format' | 'inReplyTo' | 'reaction'> {
	if (typeof DOMParser === 'undefined') {
		return { title: null, author: null, date: null, body: '', blocks: [] };
	}
	// DOMParser builds an inert document: no scripts run and nothing is loaded.
	const doc = new DOMParser().parseFromString(text, 'text/html');
	const title = collapse(doc.querySelector('title')?.textContent) || null;
	const author = collapse(doc.querySelector('meta[name="author"]')?.getAttribute('content')) || null;
	const dateText =
		doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ??
		doc.querySelector('time[datetime]')?.getAttribute('datetime') ??
		null;
	const blocks: Block[] = [];
	for (const el of Array.from(doc.body?.querySelectorAll(BLOCK_SELECTOR) ?? [])) {
		if (el.querySelector(BLOCK_SELECTOR)) continue;
		const blockText = collapse(el.textContent);
		if (!blockText) continue;
		const links: string[] = [];
		for (const a of Array.from(el.querySelectorAll('a[href]'))) {
			const resolved = normalizeAddress(a.getAttribute('href') ?? '', address);
			if (resolved !== null) links.push(resolved);
		}
		blocks.push({ text: blockText, links });
	}
	return {
		title,
		author,
		date: parseDate(dateText),
		body: blocks.map((b) => b.text).join('\n\n'),
		blocks,
	};
}

/** Reads a fetched page. `address` should already be normalized. */
export function parsePage(address: string, text: string, contentType = ''): RemotePage {
	if (looksLikeHtml(text, contentType)) {
		return { address, format: 'html', inReplyTo: null, reaction: null, ...parseHtml(address, text) };
	}
	const { yaml, body } = splitFrontMatter(text);
	const data: FrontMatter = yaml === null ? {} : parseFrontMatter(yaml);
	const inReplyToRaw = stringField(data, 'inReplyTo');
	const reactionRaw = data['reaction'];
	return {
		address,
		format: 'markdown',
		title: stringField(data, 'title'),
		author: stringField(data, 'author'),
		date: parseDate(stringField(data, 'pubDate')),
		inReplyTo: inReplyToRaw === null ? null : normalizeAddress(inReplyToRaw, address),
		reaction: isValidReaction(reactionRaw) ? reactionRaw : null,
		body,
		blocks: markdownBlocks(body, address),
	};
}
