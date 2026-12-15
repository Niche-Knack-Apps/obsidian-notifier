import { describe, expect, it } from 'vitest';
import { gatherThread, listedAddresses, MAX_ADDRESSES, type FetchedPage } from '../src/gather';
import { parsePage } from '../src/page';
import { buildThread, commentWords, MENTION_LIMIT, type Thread, type ThreadComment } from '../src/thread';
import { page } from './helpers';

const POST = 'https://ann.example/2026/12/14/live.md';

const SOURCES: Record<string, string> = {
	// Ben answers the post.
	'https://ben.example/2026/12/15/re-live.md': page(
		{ title: 'Re: Live', author: 'Ben', inReplyTo: POST, pubDate: 'Tue, 15 Dec 2026 14:05:00 GMT' },
		`Replying to [Live](${POST})\n\nMe too!`,
	),
	// Cat answers the post, earlier.
	'https://cat.example/notes/me-too.md': page(
		{ author: 'Cat', inReplyTo: POST, pubDate: '2026-12-15T10:00:00Z' },
		`Replying to [Live](${POST})\n\nSame here.`,
	),
	// Ann answers Ben, with a relative inReplyTo.
	'https://ben.example/2026/12/16/re-re-live.md': page(
		{ author: 'Ann', inReplyTo: '../15/re-live.md', pubDate: '2026-12-16' },
		'Replying to [Re: Live](https://ben.example/2026/12/15/re-live.md)\n\nThanks, Ben.',
	),
	// Two undated comments: last, in address order.
	'https://dan.example/z.md': page({ author: 'Dan', inReplyTo: POST }, 'Zed.'),
	'https://dan.example/a.md': page({ author: 'Dan', inReplyTo: POST }, 'Ay.'),
	// A blog post that mentions the post in its second paragraph.
	'https://eve.example/blog/thoughts.md': page(
		{ title: 'Thoughts', author: 'Eve', pubDate: 'Wed, 16 Dec 2026 09:00:00 GMT' },
		`An intro paragraph.\n\nAnn wrote [about this](${POST}) and I agree.\n\nMore words.`,
	),
	// A mention that only links Ben's comment.
	'https://fay.example/post.md': page(
		{ author: 'Fay', pubDate: '2026-12-17' },
		'Ben said it well: [his comment](https://ben.example/2026/12/15/re-live.md).',
	),
	// Reactions: two 👍 and a ❤️ on the post, a 👍 on Ben's comment.
	'https://gus.example/r1.md': page({ author: 'Gus', inReplyTo: POST, reaction: '👍' }, `👍 [Live](${POST})`),
	'https://hal.example/r2.md': page({ author: 'Hal', inReplyTo: POST, reaction: '👍' }, `👍 [Live](${POST})`),
	'https://ivy.example/r3.md': page({ author: 'Ivy', inReplyTo: POST, reaction: '❤️' }, `❤️ [Live](${POST})`),
	'https://jon.example/r4.md': page(
		{ author: 'Jon', inReplyTo: 'https://ben.example/2026/12/15/re-live.md', reaction: '👍' },
		'👍',
	),
	// Edited since to answer something else: dropped.
	'https://kim.example/elsewhere.md': page({ inReplyTo: 'https://other.example/post.md' }, 'Not here.'),
	// An answer to the dropped page: dropped too.
	'https://lee.example/answer.md': page({ inReplyTo: 'https://kim.example/elsewhere.md' }, 'Hm.'),
	// A cycle: dropped.
	'https://moe.example/a.md': page({ inReplyTo: 'https://moe.example/b.md' }, 'A'),
	'https://moe.example/b.md': page({ inReplyTo: 'https://moe.example/a.md' }, 'B'),
};

function pages(order: string[]) {
	return order.map((address) => parsePage(address, SOURCES[address] ?? ''));
}

function shape(comments: ThreadComment[]): unknown[] {
	return comments.map((c) => ({ address: c.address, replies: shape(c.replies) }));
}

describe('buildThread', () => {
	const addresses = Object.keys(SOURCES);
	const thread = buildThread([POST], pages(addresses), addresses.length);

	it('orders siblings oldest first, undated last by address', () => {
		expect(thread.comments.map((c) => c.address)).toEqual([
			'https://cat.example/notes/me-too.md',
			'https://ben.example/2026/12/15/re-live.md',
			'https://eve.example/blog/thoughts.md',
			'https://dan.example/a.md',
			'https://dan.example/z.md',
		]);
	});

	it('nests answers to comments and mentions of comments', () => {
		const ben = thread.comments.find((c) => c.author === 'Ben');
		expect(ben?.replies.map((c) => c.address)).toEqual([
			'https://ben.example/2026/12/16/re-re-live.md',
			'https://fay.example/post.md',
		]);
		expect(ben?.replies[1]?.kind).toBe('mention');
	});

	it('gives the same thread for any input order', () => {
		const reversed = buildThread([POST], pages(addresses.slice().reverse()), addresses.length);
		const shuffled = buildThread([POST], pages([...addresses.slice(7), ...addresses.slice(0, 7)]), addresses.length);
		expect(shape(reversed.comments)).toEqual(shape(thread.comments));
		expect(shape(shuffled.comments)).toEqual(shape(thread.comments));
		expect(reversed.reactions).toEqual(thread.reactions);
	});

	it('drops pages that answer something else, their answers, and cycles', () => {
		const all = JSON.stringify(thread);
		for (const gone of ['kim.example', 'lee.example', 'moe.example']) expect(all).not.toContain(gone);
		expect(thread.shown).toBe(11);
		expect(thread.leftOut).toBe(4);
	});

	it('counts reactions per parent and keeps them out of the comments', () => {
		expect(thread.reactions).toEqual([
			{ emoji: '👍', count: 2, authors: ['Gus', 'Hal'] },
			{ emoji: '❤️', count: 1, authors: ['Ivy'] },
		]);
		const ben = thread.comments.find((c) => c.author === 'Ben');
		expect(ben?.reactions).toEqual([{ emoji: '👍', count: 1, authors: ['Jon'] }]);
		expect(JSON.stringify(thread.comments)).not.toContain('gus.example');
	});

	it('shows words without the front matter and the "Replying to" line', () => {
		const ben = thread.comments.find((c) => c.author === 'Ben');
		expect(ben?.words).toBe('Me too!');
		expect(ben?.format).toBe('markdown');
	});

	it('shows a mention from the paragraph that links the conversation', () => {
		const eve = thread.comments.find((c) => c.author === 'Eve');
		expect(eve?.words).toBe(`Ann wrote [about this](${POST}) and I agree.\n\nMore words.`);
	});

	it('treats a mention linking both the post and a kept comment as a comment on the post', () => {
		const both = parsePage(
			'https://nia.example/both.md',
			`See [Ben](https://ben.example/2026/12/15/re-live.md) on [the post](${POST}).`,
		);
		const t = buildThread([POST], [...pages(addresses), both]);
		expect(t.comments.map((c) => c.address)).toContain('https://nia.example/both.md');
	});

	it('cuts mentions at 700 characters', () => {
		const long = parsePage('https://long.example/x.md', `[Post](${POST}) ${'word '.repeat(400)}`);
		const t = buildThread([POST], [long]);
		const words = t.comments[0]?.words ?? '';
		expect(Array.from(words).length).toBeLessThanOrEqual(MENTION_LIMIT);
		expect(words.endsWith('…')).toBe(true);
	});

	it('matches the post by any of its addresses, ignoring fragments', () => {
		const alias = 'https://ann.example/2026/12/14/live';
		const c = parsePage('https://o.example/c.md', page({ inReplyTo: `${alias}#top` }, 'Hi'));
		expect(buildThread([POST, alias], [c]).comments).toHaveLength(1);
		expect(buildThread([POST], [c]).comments).toHaveLength(0);
	});

	it('reads a mention from an HTML page', () => {
		const html = `<!doctype html><html><head><title>A post</title><meta name="author" content="Pat"></head>
<body><nav><a href="/">Home</a></nav><p>Intro.</p><p>I liked <a href="${POST}">Ann's post</a>.</p><p>After.</p>
<script>alert(1)</script></body></html>`;
		const p = parsePage('https://pat.example/a.html', html, 'text/html; charset=utf-8');
		const t = buildThread([POST], [p]);
		expect(t.comments[0]?.author).toBe('Pat');
		expect(t.comments[0]?.format).toBe('text');
		expect(t.comments[0]?.words).toBe("I liked Ann's post.\n\nAfter.");
	});
});

describe('commentWords', () => {
	it('removes only a leading "Replying to" line', () => {
		expect(commentWords('\n\nReplying to [x](y)\n\nHello\n\nReplying to later')).toBe('Hello\n\nReplying to later');
		expect(commentWords('Hello')).toBe('Hello');
	});
});

describe('gatherThread', () => {
	it('fetches each address once, leaves out what answers 404, 410 or fails', async () => {
		const asked: string[] = [];
		const fetcher = async (address: string): Promise<FetchedPage> => {
			asked.push(address);
			if (address.includes('gone')) return { status: 410, text: '', contentType: '' };
			if (address.includes('missing')) return { status: 404, text: '', contentType: '' };
			if (address.includes('broken')) throw new Error('network');
			return { status: 200, text: SOURCES[address] ?? '', contentType: 'text/markdown' };
		};
		const listed = [
			'https://ben.example/2026/12/15/re-live.md',
			'https://ben.example/2026/12/15/re-live.md#again',
			POST,
			'https://x.example/gone.md',
			'https://x.example/missing.md',
			'https://x.example/broken.md',
			'not an address',
		];
		const thread: Thread = await gatherThread([POST], listed, fetcher);
		expect(asked.sort()).toEqual([
			'https://ben.example/2026/12/15/re-live.md',
			'https://x.example/broken.md',
			'https://x.example/gone.md',
			'https://x.example/missing.md',
		]);
		expect(thread.comments).toHaveLength(1);
		expect(thread.leftOut).toBe(3);
	});

	it('reads at most 500 addresses', () => {
		const many = Array.from({ length: 600 }, (_, i) => `https://m.example/${i}.md`);
		expect(listedAddresses([POST], many)).toHaveLength(MAX_ADDRESSES);
	});
});
