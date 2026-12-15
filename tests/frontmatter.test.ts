import { describe, expect, it } from 'vitest';
import { listField, parseFrontMatter, splitFrontMatter, stringField } from '../src/frontmatter';
import { parsePage } from '../src/page';

describe('splitFrontMatter', () => {
	it('splits front matter from the body', () => {
		expect(splitFrontMatter('---\ntitle: x\n---\n\nBody\n')).toEqual({ yaml: 'title: x\n', body: '\nBody\n' });
	});

	it('handles a byte order mark and CRLF line ends', () => {
		const split = splitFrontMatter('\uFEFF---\r\ntitle: "Hi"\r\nauthor: Ben\r\n---\r\nBody\r\nmore\r\n');
		expect(split.yaml).toBe('title: "Hi"\nauthor: Ben\n');
		expect(split.body).toBe('Body\nmore\n');
	});

	it('treats a page without a closing line as having no front matter', () => {
		expect(splitFrontMatter('---\ntitle: x\nno end')).toEqual({ yaml: null, body: '---\ntitle: x\nno end' });
		expect(splitFrontMatter('# Just text')).toEqual({ yaml: null, body: '# Just text' });
	});

	it('accepts ... as the closing line', () => {
		expect(splitFrontMatter('---\na: b\n...\nrest').yaml).toBe('a: b\n');
	});
});

describe('parseFrontMatter', () => {
	it('reads unquoted, double-quoted and single-quoted scalars', () => {
		const data = parseFrontMatter(
			[
				'title: Re: Webmentions are live',
				'author: "Ben \\"B\\" Lee"',
				"inReplyTo: 'https://ann.example/it''s.md'",
				'pubDate: Tue, 15 Dec 2026 14:05:00 GMT # a comment',
				'notifier: "https://ben.example/notifier" # another',
				'empty:',
				'nothing: ~',
				'url: https://x.example/#frag',
			].join('\n'),
		);
		expect(data.title).toBe('Re: Webmentions are live');
		expect(data.author).toBe('Ben "B" Lee');
		expect(data.inReplyTo).toBe("https://ann.example/it's.md");
		expect(data.pubDate).toBe('Tue, 15 Dec 2026 14:05:00 GMT');
		expect(data.notifier).toBe('https://ben.example/notifier');
		expect(data).not.toHaveProperty('empty');
		expect(data).not.toHaveProperty('nothing');
		expect(data.url).toBe('https://x.example/#frag');
	});

	it('reads escapes in double-quoted strings', () => {
		expect(parseFrontMatter('t: "a\\tb\\u00e9\\U0001F44D\\x41\\\\"').t).toBe('a\tbé👍A\\');
	});

	it('reads emoji and other text as is', () => {
		expect(parseFrontMatter('reaction: 👍').reaction).toBe('👍');
		expect(parseFrontMatter('reaction: "❤️"').reaction).toBe('❤️');
	});

	it('reads block and flow lists', () => {
		const data = parseFrontMatter(
			['comments:', '  - "https://a.example/1.md"', '  - https://b.example/2.md', '- c', 'tags: [one, "two, three", \'four\']'].join(
				'\n',
			),
		);
		expect(data.comments).toEqual(['https://a.example/1.md', 'https://b.example/2.md', 'c']);
		expect(data.tags).toEqual(['one', 'two, three', 'four']);
	});

	it('folds quoted and plain scalars over several lines, and reads block scalars', () => {
		const data = parseFrontMatter(
			['title: "A long', '  title"', 'plain: one', '  two', 'lit: |', '  line 1', '  line 2', 'fold: >-', '  a', '  b', 'after: x'].join('\n'),
		);
		expect(data.title).toBe('A long title');
		expect(data.plain).toBe('one two');
		expect(data.lit).toBe('line 1\nline 2');
		expect(data.fold).toBe('a b');
		expect(data.after).toBe('x');
	});

	it('skips nested maps and comments, and never sets __proto__', () => {
		const data = parseFrontMatter(['# comment', 'map:', '  inner: 1', '__proto__: x', 'k: v'].join('\n'));
		expect(data).toEqual({ k: 'v' });
		expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
	});

	it('gives string and list fields', () => {
		const data = parseFrontMatter('a: " x "\nb: [1, 2]\nc: one');
		expect(stringField(data, 'a')).toBe('x');
		expect(stringField(data, 'b')).toBeNull();
		expect(stringField(data, 'missing')).toBeNull();
		expect(listField(data, 'b')).toEqual(['1', '2']);
		expect(listField(data, 'c')).toEqual(['one']);
		expect(stringField(data, 'toString')).toBeNull();
	});
});

describe('parsePage', () => {
	it('reads a comment with CRLF line ends and a byte order mark', () => {
		const text =
			'\uFEFF---\r\ntitle: "Re: Live"\r\nauthor: Ben Lee\r\ninReplyTo: "../14/live.md"\r\npubDate: "Tue, 15 Dec 2026 14:05:00 GMT"\r\nreaction: "👍"\r\n---\r\n\r\n👍 [Live](https://ann.example/2026/12/14/live.md)\r\n';
		const p = parsePage('https://ben.example/2026/12/15/r.md', text);
		expect(p.format).toBe('markdown');
		expect(p.title).toBe('Re: Live');
		expect(p.author).toBe('Ben Lee');
		expect(p.inReplyTo).toBe('https://ben.example/2026/12/14/live.md');
		expect(p.date).toBe(Date.UTC(2026, 11, 15, 14, 5));
		expect(p.reaction).toBe('👍');
		expect(p.blocks[0]?.links).toEqual(['https://ann.example/2026/12/14/live.md']);
	});

	it('ignores a reaction that is not one emoji', () => {
		const p = parsePage('https://b.example/x.md', '---\ninReplyTo: https://a.example/\nreaction: "+1"\n---\nHi');
		expect(p.reaction).toBeNull();
	});

	it('does not count images as links', () => {
		const p = parsePage('https://b.example/x.md', '![pic](https://a.example/post.md) and <https://a.example/other.md>');
		expect(p.blocks[0]?.links).toEqual(['https://a.example/other.md']);
	});
});
