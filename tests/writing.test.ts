import { describe, expect, it } from 'vitest';
import { parseFrontMatter, splitFrontMatter } from '../src/frontmatter';
import { parsePage } from '../src/page';
import { isValidReaction, QUICK_REACTIONS } from '../src/reaction';
import { commentFolder, commentNote, datePath, pageTitle, replyTitle, slugify, uniqueSlug } from '../src/writing';

describe('slugify', () => {
	it('keeps lowercase a-z, 0-9 and hyphens', () => {
		expect(slugify('Webmentions are live')).toBe('webmentions-are-live');
		expect(slugify('Re: Webmentions are live!')).toBe('re-webmentions-are-live');
		expect(slugify('  Café — déjà vu, 2026  ')).toBe('cafe-deja-vu-2026');
		expect(slugify('日本語')).toBe('page');
		expect(slugify('')).toBe('page');
	});

	it('is at most 60 characters and never ends in a hyphen', () => {
		const slug = slugify(`${'a'.repeat(59)} b c`);
		expect(slug.length).toBeLessThanOrEqual(60);
		expect(slug.endsWith('-')).toBe(false);
		expect(slugify('word '.repeat(30)).length).toBeLessThanOrEqual(60);
	});
});

describe('uniqueSlug', () => {
	it('adds a number when the name is taken', () => {
		const taken = new Set(['live', 'live-2']);
		expect(uniqueSlug('live', (s) => taken.has(s))).toBe('live-3');
		expect(uniqueSlug('free', (s) => taken.has(s))).toBe('free');
	});

	it('stays within 60 characters', () => {
		const long = 'x'.repeat(60);
		const slug = uniqueSlug(long, (s) => s === long);
		expect(slug).toBe(`${'x'.repeat(58)}-2`);
	});
});

describe('replyTitle', () => {
	it('adds Re: once', () => {
		expect(replyTitle('Webmentions are live')).toBe('Re: Webmentions are live');
		expect(replyTitle('Re: Webmentions are live')).toBe('Re: Webmentions are live');
		expect(replyTitle('RE:Webmentions')).toBe('Re: Webmentions');
		expect(replyTitle('re :  spaced   out ')).toBe('Re: spaced out');
		expect(replyTitle('Return of the King')).toBe('Re: Return of the King');
	});
});

describe('pageTitle', () => {
	const address = 'https://ann.example/x.md';
	it('takes front matter title first', () => {
		expect(pageTitle('---\ntitle: "From front matter"\n---\n# Heading\n', address)).toBe('From front matter');
	});
	it('then the first # heading', () => {
		expect(pageTitle('---\nauthor: x\n---\nIntro\n## Two\n# The heading #\n', address)).toBe('The heading');
		expect(pageTitle('\uFEFF# One\r\n# Two', address)).toBe('One');
	});
	it('then the HTML title', () => {
		expect(pageTitle('<!doctype html><title> Ann&#39;s &amp; Ben&apos;s\n page </title><h1>No</h1>', address)).toBe(
			"Ann's & Ben's page",
		);
	});
	it('else the address', () => {
		expect(pageTitle('Just text, no title.', address)).toBe(address);
		expect(pageTitle('<html><body>none</body></html>', address)).toBe(address);
	});
});

describe('isValidReaction', () => {
	it('accepts one emoji', () => {
		for (const emoji of [...QUICK_REACTIONS, '🚀', '👍🏽', '🇳🇴', '👨‍👩‍👧', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '#️⃣']) {
			expect(isValidReaction(emoji), emoji).toBe(true);
		}
	});
	it('rejects letters, digits, spaces, several emoji and long values', () => {
		for (const bad of ['', '+1', 'ok', '👍 ', ' 👍', '👍👍', '1️⃣', '<3', '👍!', 'ä', '\u0000', '👍\n', '🏳️‍🌈🏳️‍🌈', 5, null]) {
			expect(isValidReaction(bad), String(bad)).toBe(false);
		}
	});
	it('limits a reaction to 8 characters', () => {
		expect(isValidReaction('👩‍❤️‍💋‍👨')).toBe(true); // 8 characters, 27 bytes
		expect(isValidReaction('👨🏽‍❤️‍💋‍👨🏽')).toBe(false); // 10 characters
	});
});

describe('commentNote', () => {
	const date = new Date(Date.UTC(2026, 11, 15, 14, 5));
	const base = {
		title: 'Webmentions [are] live',
		address: 'https://ann.example/2026/12/14/live.md',
		author: 'Ben "B" Lee',
		notifier: 'https://ben.example/notifier',
		date,
	};

	it('writes a comment per SPEC §1', () => {
		const text = commentNote(base);
		expect(text).toBe(
			[
				'---',
				'title: "Re: Webmentions [are] live"',
				'author: "Ben \\"B\\" Lee"',
				'inReplyTo: "https://ann.example/2026/12/14/live.md"',
				'pubDate: "Tue, 15 Dec 2026 14:05:00 GMT"',
				'notifier: "https://ben.example/notifier"',
				'---',
				'',
				'Replying to [Webmentions \\[are\\] live](https://ann.example/2026/12/14/live.md)',
				'',
				'',
			].join('\n'),
		);
		const parsed = parsePage('https://ben.example/c.md', text);
		expect(parsed.inReplyTo).toBe(base.address);
		expect(parsed.author).toBe('Ben "B" Lee');
		expect(parsed.title).toBe('Re: Webmentions [are] live');
		expect(parsed.date).toBe(date.getTime());
		expect(text.split('---')[2]).toContain(base.address);
	});

	it('never doubles Re:', () => {
		const text = commentNote({ ...base, title: 'Re: Webmentions are live' });
		expect(parseFrontMatter(splitFrontMatter(text).yaml ?? '').title).toBe('Re: Webmentions are live');
	});

	it('leaves out an empty author and wraps odd addresses', () => {
		const text = commentNote({ ...base, author: ' ', address: 'https://ann.example/a_(b).md' });
		expect(text).not.toContain('author:');
		expect(text).toContain('](<https://ann.example/a_(b).md>)');
	});

	it('writes a reaction', () => {
		const text = commentNote({ ...base, title: 'Live', reaction: '🎉' });
		const parsed = parsePage('https://ben.example/r.md', text);
		expect(parsed.reaction).toBe('🎉');
		expect(splitFrontMatter(text).body.trim()).toBe('🎉 [Live](https://ann.example/2026/12/14/live.md)');
	});
});

describe('comment folders', () => {
	it('puts comments in <site>/<comments>/YYYY/MM/DD', () => {
		const date = new Date(2026, 0, 5, 12);
		expect(datePath(date)).toBe('2026/01/05');
		expect(commentFolder('site', 'comments', date)).toBe('site/comments/2026/01/05');
		expect(commentFolder('/site/', '', date)).toBe('site/2026/01/05');
		expect(commentFolder('', 'comments/', date)).toBe('comments/2026/01/05');
	});
});
