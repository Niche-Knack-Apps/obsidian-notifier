/**
 * Writing approvals into posts (SPEC §6 `approved`): `add` puts a comment's
 * address in the post's `comments` list, `remove` takes it out. Applying an item
 * twice changes nothing.
 */

import { addressKey } from './addresses';
import type { ApprovedItem } from './api';

export interface NotWritten {
	item: ApprovedItem;
	reason: string;
}

/** The notes the approvals are written into. */
export interface PostNotes {
	/** The vault path of the note for a post, or null when there is none. */
	find(post: string): string | null;
	/** The note's `comments` list as it is now. */
	comments(path: string): string[];
	/** Changes the note's front matter; `fn` mutates it in place. */
	update(path: string, fn: (frontmatter: Record<string, unknown>) => void): Promise<void>;
}

export const NO_NOTE = 'No note for this post yet.';

/** A front matter `comments` value as a list of strings. */
export function commentsList(value: unknown): string[] {
	if (typeof value === 'string') return value.trim() === '' ? [] : [value];
	if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
	return [];
}

/** The list after the items, in order. Entries are compared as addresses. */
export function applyToList(list: string[], items: ApprovedItem[]): string[] {
	let out = list.slice();
	for (const item of items) {
		const key = addressKey(item.comment);
		if (item.action === 'add') {
			if (!out.some((entry) => addressKey(entry) === key)) out.push(item.comment);
		} else {
			out = out.filter((entry) => addressKey(entry) !== key);
		}
	}
	return out;
}

function sameList(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((value, i) => value === b[i]);
}

/** Applies the items to a front matter object. Returns whether anything changed. */
export function applyToFrontMatter(frontmatter: Record<string, unknown>, items: ApprovedItem[]): boolean {
	const before = commentsList(frontmatter['comments']);
	const after = applyToList(before, items);
	if (sameList(before, after)) return false;
	if (after.length === 0) delete frontmatter['comments'];
	else frontmatter['comments'] = after;
	return true;
}

/** Sorted by `seq`, each `seq` once. */
export function orderItems(items: ApprovedItem[]): ApprovedItem[] {
	const bySeq = new Map<number, ApprovedItem>();
	for (const item of items) bySeq.set(item.seq, item);
	return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
}

export interface ApplyResult {
	/** Notes whose `comments` changed. */
	changed: string[];
	/** Items to try again at the next check. */
	notWritten: NotWritten[];
}

/**
 * Applies approved items to their posts' notes. Items for the same post are
 * written in one edit, and only when the list would change. Items whose post has
 * no note, or whose note can't be edited, are returned to be tried again.
 */
export async function applyApproved(items: ApprovedItem[], notes: PostNotes): Promise<ApplyResult> {
	const groups = new Map<string, ApprovedItem[]>();
	for (const item of orderItems(items)) {
		const key = addressKey(item.post);
		const group = groups.get(key) ?? [];
		group.push(item);
		groups.set(key, group);
	}
	const changed: string[] = [];
	const notWritten: NotWritten[] = [];
	for (const group of groups.values()) {
		const first = group[0];
		if (!first) continue;
		const path = notes.find(first.post);
		if (path === null) {
			for (const item of group) notWritten.push({ item, reason: NO_NOTE });
			continue;
		}
		const before = notes.comments(path);
		if (sameList(before, applyToList(before, group))) continue;
		try {
			let didChange = false;
			await notes.update(path, (frontmatter) => {
				didChange = applyToFrontMatter(frontmatter, group);
			});
			if (didChange) changed.push(path);
		} catch (error) {
			const reason = `Couldn't edit ${path}: ${error instanceof Error ? error.message : String(error)}`;
			for (const item of group) notWritten.push({ item, reason });
		}
	}
	return { changed, notWritten };
}
