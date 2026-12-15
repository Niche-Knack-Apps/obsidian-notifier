import { describe, expect, it } from 'vitest';
import { renderPlainText, renderSafeMarkdown, safeHref } from '../src/safe-markdown';

function render(source: string, base?: string): HTMLElement {
	const el = document.createElement('div');
	renderSafeMarkdown(el, source, { base });
	return el;
}

const HOSTILE = [
	'<script>alert(1)</script>',
	'<img src=x onerror=alert(1)>',
	'<iframe src="https://evil.example"></iframe>',
	'<a href="javascript:alert(1)">x</a>',
	'<svg onload=alert(1)>',
	'<style>body{display:none}</style>',
	'![x](https://evil.example/track.png)',
	'![[secret note]]',
	'[[Private note]]',
	'[click](javascript:alert(1))',
	'[data](data:text/html,<script>alert(1)</script>)',
	'[file](file:///etc/passwd)',
	'[app](obsidian://open?vault=x)',
	'[rel](/relative)',
	'<javascript:alert(1)>',
].join('\n\n');

describe('renderSafeMarkdown', () => {
	it('never creates script, img, iframe, style, svg or form elements', () => {
		const el = render(HOSTILE);
		expect(el.querySelectorAll('script, img, iframe, style, svg, object, embed, form, input, video, audio')).toHaveLength(0);
	});

	it('keeps HTML, wikilinks and embeds as plain text', () => {
		const el = render(HOSTILE);
		expect(el.textContent).toContain('<script>alert(1)</script>');
		expect(el.textContent).toContain('![[secret note]]');
		expect(el.textContent).toContain('[[Private note]]');
	});

	it('makes only http(s) links', () => {
		const el = render(`${HOSTILE}\n\n[ok](https://ok.example/a) and http://plain.example/b.`);
		const hrefs = Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href'));
		expect(hrefs).toEqual(['https://ok.example/a', 'http://plain.example/b']);
		for (const a of Array.from(el.querySelectorAll('a'))) {
			expect(a.getAttribute('target')).toBe('_blank');
			expect(a.getAttribute('rel')).toContain('noopener');
		}
		expect(el.querySelectorAll('[onerror], [onload], [onclick]')).toHaveLength(0);
	});

	it('resolves relative links against the comment address', () => {
		const el = render('[rel](/relative)', 'https://ben.example/2026/x.md');
		expect(el.querySelector('a')?.getAttribute('href')).toBe('https://ben.example/relative');
	});

	it('shows images as their alt text', () => {
		const el = render('Look: ![a red bike](https://x.example/bike.png)');
		expect(el.textContent).toBe('Look: a red bike');
	});

	it('renders paragraphs, emphasis, strong, code and blockquotes', () => {
		const el = render('One *two* **three** _four_ `<b>five</b>`\nline two\n\n> quoted **bold**\n> more\n\nsnake_case_word');
		const ps = el.querySelectorAll(':scope > p');
		expect(ps).toHaveLength(2);
		expect(el.querySelector('em')?.textContent).toBe('two');
		expect(el.querySelector('strong')?.textContent).toBe('three');
		expect(el.querySelectorAll('em')[1]?.textContent).toBe('four');
		expect(el.querySelector('code')?.textContent).toBe('<b>five</b>');
		expect(el.querySelector('p br')).not.toBeNull();
		expect(el.querySelector('blockquote strong')?.textContent).toBe('bold');
		expect(ps[1]?.textContent).toBe('snake_case_word');
	});

	it('keeps code blocks as text', () => {
		const el = render('```\n<script>x</script>\n*not em*\n```');
		expect(el.querySelector('pre code')?.textContent).toBe('<script>x</script>\n*not em*');
		expect(el.querySelector('em')).toBeNull();
	});

	it('handles escapes and stray markers', () => {
		const el = render('\\*not em\\* and 2 * 3 * 4 and a lone ** and [unclosed');
		expect(el.querySelector('em, strong')).toBeNull();
		expect(el.textContent).toBe('*not em* and 2 * 3 * 4 and a lone ** and [unclosed');
	});

	it('does not nest links', () => {
		const el = render('[see https://inner.example/ here](https://outer.example/)');
		expect(el.querySelectorAll('a')).toHaveLength(1);
		expect(el.querySelector('a')?.getAttribute('href')).toBe('https://outer.example/');
	});
});

describe('safeHref', () => {
	it('accepts only http and https', () => {
		expect(safeHref('https://a.example/x')).toBe('https://a.example/x');
		expect(safeHref('HTTP://A.example')).toBe('http://a.example/');
		expect(safeHref('javascript:alert(1)')).toBeNull();
		expect(safeHref(' data:text/html,x')).toBeNull();
		expect(safeHref('mailto:a@b.example')).toBeNull();
		expect(safeHref('/x')).toBeNull();
	});
});

describe('renderPlainText', () => {
	it('makes paragraphs of text nodes', () => {
		const el = document.createElement('div');
		renderPlainText(el, '<b>hi</b>\n\nsecond');
		expect(el.querySelectorAll('p')).toHaveLength(2);
		expect(el.querySelector('b')).toBeNull();
	});
});
