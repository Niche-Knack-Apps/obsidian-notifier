import { describe, expect, it } from 'vitest';
import type { ApprovedItem } from '../src/api';
import { applyApproved, applyToFrontMatter, applyToList, commentsList, NO_NOTE, type PostNotes } from '../src/approved';

const POST = 'https://ann.example/2026/12/14/live.md';
const BEN = 'https://ben.example/2026/12/15/re-live.md';
const CAT = 'https://cat.example/me-too.md';

function item(seq: number, action: 'add' | 'remove', comment: string, post = POST): ApprovedItem {
	return { seq, action, post, comment, at: null };
}

/** Notes kept in memory, with the same shape processFrontMatter gives. */
class MemoryNotes implements PostNotes {
	writes = 0;
	notes = new Map<string, Record<string, unknown>>();
	paths = new Map<string, string>();

	find(post: string): string | null {
		return this.paths.get(post) ?? null;
	}
	comments(path: string): string[] {
		return commentsList(this.notes.get(path)?.['comments']);
	}
	async update(path: string, fn: (frontmatter: Record<string, unknown>) => void): Promise<void> {
		const frontmatter = this.notes.get(path);
		if (!frontmatter) throw new Error('no such note');
		fn(frontmatter);
		this.writes++;
	}
}

describe('applyToList', () => {
	it('adds once and removes, comparing addresses', () => {
		const once = applyToList([], [item(1, 'add', BEN)]);
		expect(once).toEqual([BEN]);
		expect(applyToList(once, [item(1, 'add', BEN)])).toEqual([BEN]);
		expect(applyToList(once, [item(2, 'add', `${BEN}#c`)])).toEqual([BEN]);
		expect(applyToList([BEN, CAT], [item(3, 'remove', BEN.replace('ben.example', 'BEN.example'))])).toEqual([CAT]);
		expect(applyToList([CAT], [item(4, 'remove', BEN)])).toEqual([CAT]);
	});
});

describe('applyToFrontMatter', () => {
	it('leaves the rest of the front matter alone and reports changes', () => {
		const fm: Record<string, unknown> = { title: 'Live', comments: [CAT] };
		expect(applyToFrontMatter(fm, [item(1, 'add', BEN)])).toBe(true);
		expect(fm).toEqual({ title: 'Live', comments: [CAT, BEN] });
		expect(applyToFrontMatter(fm, [item(1, 'add', BEN)])).toBe(false);
		expect(applyToFrontMatter(fm, [item(2, 'remove', CAT), item(3, 'remove', BEN)])).toBe(true);
		expect(fm).toEqual({ title: 'Live' });
	});

	it('turns a single string into a list', () => {
		const fm: Record<string, unknown> = { comments: CAT };
		applyToFrontMatter(fm, [item(1, 'add', BEN)]);
		expect(fm.comments).toEqual([CAT, BEN]);
	});
});

describe('applyApproved', () => {
	it('changes nothing when applied twice', async () => {
		const notes = new MemoryNotes();
		notes.paths.set(POST, 'site/2026/12/14/live.md');
		notes.notes.set('site/2026/12/14/live.md', { title: 'Live', comments: [CAT] });
		const items = [item(13, 'add', BEN), item(12, 'add', CAT)];

		const first = await applyApproved(items, notes);
		expect(first.changed).toEqual(['site/2026/12/14/live.md']);
		expect(notes.notes.get('site/2026/12/14/live.md')).toEqual({ title: 'Live', comments: [CAT, BEN] });
		expect(notes.writes).toBe(1);

		const second = await applyApproved(items, notes);
		expect(second).toEqual({ changed: [], notWritten: [] });
		expect(notes.writes).toBe(1);
		expect(notes.notes.get('site/2026/12/14/live.md')).toEqual({ title: 'Live', comments: [CAT, BEN] });
	});

	it('applies items in seq order', async () => {
		const notes = new MemoryNotes();
		notes.paths.set(POST, 'p.md');
		notes.notes.set('p.md', {});
		await applyApproved([item(2, 'remove', BEN), item(1, 'add', BEN), item(3, 'add', CAT)], notes);
		expect(notes.notes.get('p.md')).toEqual({ comments: [CAT] });
	});

	it('keeps items whose post has no note, and writes them once it appears', async () => {
		const notes = new MemoryNotes();
		const other = 'https://ann.example/other.md';
		notes.paths.set(other, 'other.md');
		notes.notes.set('other.md', {});
		const result = await applyApproved([item(1, 'add', BEN), item(2, 'add', CAT, other)], notes);
		expect(result.notWritten).toEqual([{ item: item(1, 'add', BEN), reason: NO_NOTE }]);
		expect(notes.notes.get('other.md')).toEqual({ comments: [CAT] });

		notes.paths.set(POST, 'live.md');
		notes.notes.set('live.md', { title: 'Live' });
		const retry = await applyApproved(result.notWritten.map((n) => n.item), notes);
		expect(retry.notWritten).toEqual([]);
		expect(notes.notes.get('live.md')).toEqual({ title: 'Live', comments: [BEN] });
	});

	it('keeps items whose note could not be edited', async () => {
		const notes = new MemoryNotes();
		notes.paths.set(POST, 'gone.md');
		const result = await applyApproved([item(1, 'add', BEN)], notes);
		expect(result.notWritten[0]?.reason).toContain('no such note');
	});
});
