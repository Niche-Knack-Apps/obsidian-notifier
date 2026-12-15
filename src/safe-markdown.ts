/**
 * A tiny, safe Markdown renderer for words from other sites.
 *
 * It builds the DOM element by element and puts all text in text nodes, so
 * nothing from a page is ever parsed as HTML. It knows paragraphs, emphasis,
 * strong, inline code, code blocks, blockquotes and http(s) links. Images show
 * their alt text; wikilinks, embeds and HTML show as plain text.
 */

export interface RenderOptions {
	/** Relative links are resolved against this address. */
	base?: string;
}

interface InlineOptions extends RenderOptions {
	links: boolean;
}

const MAX_DEPTH = 8;
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!<>|~"']/;

/** An absolute http(s) address for a link, or null. */
export function safeHref(raw: string, base?: string): string | null {
	try {
		const url = base ? new URL(raw.trim(), base) : new URL(raw.trim());
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

/** Adds a link that opens in the browser. */
export function externalLink(parent: HTMLElement, href: string, text?: string): HTMLAnchorElement {
	const a = parent.createEl('a', {
		cls: 'external-link',
		href,
		attr: { target: '_blank', rel: 'noopener nofollow noreferrer' },
	});
	if (text !== undefined) a.setText(text);
	a.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		window.open(href, '_blank', 'noopener');
	});
	return a;
}

function appendText(parent: HTMLElement, text: string): void {
	const lines = text.split('\n');
	lines.forEach((line, i) => {
		if (i > 0) parent.createEl('br');
		if (line) parent.appendText(line);
	});
}

function unescape(text: string): string {
	return text.replace(/\\(.)/g, (whole, c: string) => (ESCAPABLE.test(c) ? c : whole));
}

interface LinkMatch {
	label: string;
	dest: string;
	end: number;
}

/** Reads `[label](dest "title")` starting at the `[` at `start`. */
function parseLink(text: string, start: number): LinkMatch | null {
	let depth = 0;
	let j = start;
	for (; j < text.length; j++) {
		const c = text[j];
		if (c === '\\') {
			j++;
			continue;
		}
		if (c === '[') depth++;
		else if (c === ']') {
			depth--;
			if (depth === 0) break;
		}
	}
	if (j >= text.length || text[j + 1] !== '(') return null;
	const label = text.slice(start + 1, j);
	let k = j + 2;
	while (k < text.length && /[ \t\n]/.test(text[k] ?? '')) k++;
	let dest: string;
	if (text[k] === '<') {
		const close = text.indexOf('>', k);
		if (close < 0) return null;
		dest = text.slice(k + 1, close);
		k = close + 1;
	} else {
		const from = k;
		let parens = 0;
		while (k < text.length) {
			const c = text[k] ?? '';
			if (c === '\\') {
				k += 2;
				continue;
			}
			if (/\s/.test(c)) break;
			if (c === '(') parens++;
			if (c === ')') {
				if (parens === 0) break;
				parens--;
			}
			k++;
		}
		dest = text.slice(from, k);
	}
	while (k < text.length && /[ \t\n]/.test(text[k] ?? '')) k++;
	const quote = text[k];
	if (quote === '"' || quote === "'" || quote === '(') {
		const close = text.indexOf(quote === '(' ? ')' : quote, k + 1);
		if (close < 0) return null;
		k = close + 1;
		while (k < text.length && /[ \t\n]/.test(text[k] ?? '')) k++;
	}
	if (text[k] !== ')') return null;
	return { label, dest: unescape(dest), end: k + 1 };
}

/** The index of the closing delimiter for emphasis opened just before `from`, or -1. */
function findClosing(text: string, from: number, delim: string): number {
	const c = delim[0] ?? '';
	for (let j = from; j < text.length; j++) {
		const ch = text[j];
		if (ch === '\\') {
			j++;
			continue;
		}
		if (ch === '`') {
			const close = text.indexOf('`', j + 1);
			if (close > 0) j = close;
			continue;
		}
		if (!text.startsWith(delim, j)) continue;
		if (/\s/.test(text[j - 1] ?? ' ')) continue;
		if (delim.length === 1) {
			if (text[j + 1] === c) {
				j++;
				continue;
			}
			if (text[j - 1] === c) continue;
		}
		if (c === '_' && /[\p{L}\p{N}]/u.test(text[j + delim.length] ?? '')) continue;
		if (j > from) return j;
	}
	return -1;
}

function renderInline(parent: HTMLElement, text: string, options: InlineOptions, depth: number): void {
	if (depth > MAX_DEPTH) {
		appendText(parent, text);
		return;
	}
	let buffer = '';
	const flush = (): void => {
		if (buffer) appendText(parent, buffer);
		buffer = '';
	};
	let i = 0;
	while (i < text.length) {
		const c = text[i] ?? '';
		const rest = text.slice(i);

		if (c === '\\' && i + 1 < text.length && ESCAPABLE.test(text[i + 1] ?? '')) {
			buffer += text[i + 1];
			i += 2;
			continue;
		}

		if (c === '`') {
			const run = /^`+/.exec(rest)?.[0] ?? '`';
			const close = text.indexOf(run, i + run.length);
			if (close >= 0) {
				flush();
				parent.createEl('code', { text: text.slice(i + run.length, close).replace(/\n/g, ' ') });
				i = close + run.length;
			} else {
				buffer += run;
				i += run.length;
			}
			continue;
		}

		if (rest.startsWith('![[') || rest.startsWith('[[')) {
			const close = text.indexOf(']]', i);
			if (close >= 0) {
				buffer += text.slice(i, close + 2);
				i = close + 2;
				continue;
			}
		}

		if (c === '!' && text[i + 1] === '[') {
			const image = parseLink(text, i + 1);
			if (image) {
				buffer += unescape(image.label);
				i = image.end;
				continue;
			}
		}

		if (c === '[') {
			const link = parseLink(text, i);
			if (link) {
				flush();
				const href = options.links ? safeHref(link.dest, options.base) : null;
				const target = href ? externalLink(parent, href) : parent;
				renderInline(target, link.label, { ...options, links: false }, depth + 1);
				i = link.end;
				continue;
			}
		}

		if (c === '<' && options.links) {
			const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(rest);
			const href = auto ? safeHref(auto[1] ?? '') : null;
			if (auto && href) {
				flush();
				externalLink(parent, href, auto[1]);
				i += auto[0].length;
				continue;
			}
		}

		if ((c === 'h' || c === 'H') && options.links && /^https?:\/\//i.test(rest) && (i === 0 || /[\s(*_~]/.test(text[i - 1] ?? ''))) {
			const raw = (/^https?:\/\/[^\s<>"'`]+/i.exec(rest)?.[0] ?? '').replace(/[.,;:!?)\]*_]+$/, '');
			const href = safeHref(raw);
			if (href) {
				flush();
				externalLink(parent, href, raw);
				i += raw.length;
				continue;
			}
		}

		if (c === '*' || c === '_') {
			const delim = text[i + 1] === c ? c + c : c;
			const after = text[i + delim.length] ?? '';
			const before = text[i - 1] ?? '';
			const opens = after !== '' && !/\s/.test(after) && !(c === '_' && /[\p{L}\p{N}]/u.test(before));
			if (opens) {
				const close = findClosing(text, i + delim.length, delim);
				if (close > i + delim.length - 1) {
					flush();
					const el = parent.createEl(delim.length === 2 ? 'strong' : 'em');
					renderInline(el, text.slice(i + delim.length, close), options, depth + 1);
					i = close + delim.length;
					continue;
				}
			}
			buffer += delim;
			i += delim.length;
			continue;
		}

		buffer += c;
		i++;
	}
	flush();
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const QUOTE = /^ {0,3}>/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

function startsBlock(line: string): boolean {
	return FENCE.test(line) || QUOTE.test(line) || HEADING.test(line);
}

function renderBlocks(parent: HTMLElement, source: string, options: RenderOptions, depth: number): void {
	const lines = source.replace(/\r\n?/g, '\n').split('\n');
	let i = 0;
	while (i < lines.length) {
		const line = lines[i] ?? '';
		if (line.trim() === '') {
			i++;
			continue;
		}

		const fence = FENCE.exec(line);
		if (fence) {
			const marker = fence[1] ?? '```';
			const code: string[] = [];
			i++;
			while (i < lines.length && !new RegExp(`^ {0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}[ \\t]*$`).test(lines[i] ?? '')) {
				code.push(lines[i] ?? '');
				i++;
			}
			i++;
			parent.createEl('pre').createEl('code', { text: code.join('\n') });
			continue;
		}

		if (QUOTE.test(line)) {
			const inner: string[] = [];
			while (i < lines.length && QUOTE.test(lines[i] ?? '')) {
				inner.push((lines[i] ?? '').replace(/^ {0,3}> ?/, ''));
				i++;
			}
			const quote = parent.createEl('blockquote');
			if (depth < MAX_DEPTH) renderBlocks(quote, inner.join('\n'), options, depth + 1);
			else appendText(quote, inner.join('\n'));
			continue;
		}

		const heading = HEADING.exec(line);
		if (heading) {
			const p = parent.createEl('p', { cls: 'notifier-heading' });
			renderInline(p.createEl('strong'), heading[2] ?? '', { ...options, links: true }, depth);
			i++;
			continue;
		}

		const paragraph: string[] = [];
		while (i < lines.length && (lines[i] ?? '').trim() !== '' && (paragraph.length === 0 || !startsBlock(lines[i] ?? ''))) {
			paragraph.push((lines[i] ?? '').trim());
			i++;
		}
		renderInline(parent.createEl('p'), paragraph.join('\n'), { ...options, links: true }, depth);
	}
}

/** Renders Markdown from another site into `parent`. */
export function renderSafeMarkdown(parent: HTMLElement, source: string, options: RenderOptions = {}): void {
	renderBlocks(parent, source, options, 0);
}

/** Renders plain text as paragraphs. */
export function renderPlainText(parent: HTMLElement, text: string): void {
	for (const block of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
		if (block.trim()) appendText(parent.createEl('p'), block.trim());
	}
}
