import { describe, expect, it } from 'vitest';
import { CONVERSATION_LABEL, mountConversation } from '../src/conversation-view';
import { ConversationStore, type FetchedPage } from '../src/gather';
import { page } from './helpers';

const POST = 'https://ann.example/2026/12/14/live.md';
const BEN = 'https://ben.example/c.md';
const CAT = 'https://cat.example/c.md';

const SOURCES: Record<string, string> = {
	[BEN]: page({ author: 'Ben', inReplyTo: POST, pubDate: '2026-12-15' }, `Replying to [Live](${POST})\n\nMe **too**! <img src=x onerror=alert(1)>`),
	[CAT]: page({ author: 'Cat', inReplyTo: BEN, pubDate: '2026-12-16' }, 'Agreed.'),
	'https://dan.example/r.md': page({ author: 'Dan', inReplyTo: POST, reaction: '🎉' }, '🎉'),
};

function host(postAddresses: string[], fetched: string[] = [], current: string[] = Object.keys(SOURCES)) {
	const store = new ConversationStore(async (address): Promise<FetchedPage> => {
		fetched.push(address);
		return { status: 200, text: SOURCES[address] ?? '', contentType: 'text/markdown' };
	});
	return { store, postAddresses: () => postAddresses, commentsFor: () => current };
}

async function settle(): Promise<void> {
	for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

describe('mountConversation', () => {
	it('shows the conversation in its own labelled, read-only box', async () => {
		const box = document.createElement('div');
		mountConversation(box, host([POST]), 'site/live.md', Object.keys(SOURCES));
		await settle();
		expect(box.classList.contains('notifier-conversation')).toBe(true);
		expect(box.getAttribute('contenteditable')).toBe('false');
		expect(box.querySelector('.notifier-conversation-label')?.textContent).toBe(CONVERSATION_LABEL);
		const comments = box.querySelectorAll('.notifier-comment');
		expect(comments).toHaveLength(2);
		expect(comments[0]?.querySelector('.notifier-author')?.textContent).toBe('Ben');
		expect(comments[0]?.querySelector('.notifier-replies .notifier-author')?.textContent).toBe('Cat');
		expect(comments[0]?.querySelector('a.notifier-open')?.getAttribute('href')).toBe(BEN);
		expect(comments[0]?.querySelector('.notifier-words strong')?.textContent).toBe('too');
		expect(box.querySelector('img')).toBeNull();
		expect(box.querySelector(':scope .notifier-conversation-body > .notifier-reactions')?.textContent).toBe('🎉 1');
	});

	it('uses the cache, and the refresh button reads the list and fetches again', async () => {
		const fetched: string[] = [];
		const current = [BEN];
		const h = host([POST], fetched, current);
		const box = document.createElement('div');
		mountConversation(box, h, 'site/live.md', [BEN]);
		await settle();
		mountConversation(document.createElement('div'), h, 'site/live.md', [BEN]);
		await settle();
		expect(fetched).toEqual([BEN]);
		box.querySelector<HTMLButtonElement>('.notifier-refresh')?.click();
		await settle();
		expect(fetched).toEqual([BEN, BEN]);
		current.push(CAT);
		box.querySelector<HTMLButtonElement>('.notifier-refresh')?.click();
		await settle();
		expect(fetched.slice(2).sort()).toEqual([BEN, CAT]);
		expect(box.querySelectorAll('.notifier-comment')).toHaveLength(2);
	});

	it('says so when the note has no address', () => {
		const box = document.createElement('div');
		mountConversation(box, host([]), 'drafts/x.md', [BEN]);
		expect(box.textContent).toContain("Can't tell this note's web address");
	});
});

describe('ConversationStore', () => {
	it('fetches again after 10 minutes', async () => {
		let now = 0;
		let calls = 0;
		const store = new ConversationStore(
			async () => {
				calls++;
				return { status: 404, text: '', contentType: '' };
			},
			10 * 60 * 1000,
			() => now,
		);
		await store.load([POST], [BEN]);
		await store.load([POST], [BEN]);
		expect(calls).toBe(1);
		now = 10 * 60 * 1000;
		await store.load([POST], [BEN]);
		expect(calls).toBe(2);
	});
});
