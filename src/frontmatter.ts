/**
 * A small reader for the front matter of pages fetched from other sites.
 *
 * It reads top-level `key: value` pairs: plain, single- and double-quoted scalars
 * (also when they run over several lines), block scalars (`|`, `>`), and lists
 * (`- item` lines or `[a, b]`). Nested maps are skipped. It never evaluates tags,
 * anchors or anything else, so a hostile page can only give odd strings.
 */

export type FrontValue = string | string[];
export type FrontMatter = Record<string, FrontValue>;

export interface SplitPage {
	/** The YAML between the `---` lines, or null when the page has no front matter. */
	yaml: string | null;
	/** Everything after the front matter, with `\n` line ends. */
	body: string;
}

/** Removes a byte order mark and turns CRLF and CR line ends into LF. */
export function normalizeText(text: string): string {
	return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export function splitFrontMatter(text: string): SplitPage {
	const clean = normalizeText(text);
	const open = /^---[ \t]*\n/.exec(clean);
	if (!open) return { yaml: null, body: clean };
	const rest = clean.slice(open[0].length);
	const close = /^(?:---|\.\.\.)[ \t]*$/m.exec(rest);
	if (!close) return { yaml: null, body: clean };
	const yaml = rest.slice(0, close.index);
	let body = rest.slice(close.index + close[0].length);
	if (body.startsWith('\n')) body = body.slice(1);
	return { yaml, body };
}

const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"\-?:,[\]{}][^:]*?|-[^\s:][^:]*?)[ \t]*:(?:[ \t]+(.*))?$/;

function indentOf(line: string): number {
	const m = /^[ \t]*/.exec(line);
	return m ? m[0].length : 0;
}

function unquoteKey(key: string): string {
	if (key.startsWith('"')) return parseDoubleQuoted(key).value;
	if (key.startsWith("'")) return key.slice(1, -1).replace(/''/g, "'");
	return key.trim();
}

/** Strips a ` # comment` from a plain scalar. */
function stripComment(value: string): string {
	const m = /(^|[ \t])#/.exec(value);
	return m ? value.slice(0, m.index) : value;
}

/** Folds the lines of a flow scalar: single line breaks become spaces, blank lines become `\n`. */
function foldLines(lines: string[]): string {
	let out = '';
	let pendingBreaks = 0;
	for (const raw of lines) {
		const line = raw.trim();
		if (line === '') {
			pendingBreaks++;
			continue;
		}
		if (out !== '') out += pendingBreaks > 0 ? '\n'.repeat(pendingBreaks) : ' ';
		pendingBreaks = 0;
		out += line;
	}
	return out;
}

const DOUBLE_ESCAPES: Record<string, string> = {
	'0': '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r',
	e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\u0085', _: '\u00a0',
	L: '\u2028', P: '\u2029',
};

/** Reads a double-quoted scalar from the start of `text`; `end` is the index after the closing quote. */
function parseDoubleQuoted(text: string): { value: string; end: number } {
	let out = '';
	let i = 1;
	while (i < text.length) {
		const c = text[i] ?? '';
		if (c === '"') return { value: out, end: i + 1 };
		if (c === '\\') {
			const next = text[i + 1] ?? '';
			const hexLength = next === 'x' ? 2 : next === 'u' ? 4 : next === 'U' ? 8 : 0;
			if (hexLength > 0) {
				const hex = text.slice(i + 2, i + 2 + hexLength);
				const code = /^[0-9a-fA-F]+$/.test(hex) && hex.length === hexLength ? parseInt(hex, 16) : NaN;
				if (Number.isFinite(code) && code <= 0x10ffff) out += String.fromCodePoint(code);
				i += 2 + hexLength;
				continue;
			}
			const mapped = DOUBLE_ESCAPES[next];
			if (mapped !== undefined) out += mapped;
			else out += next;
			i += 2;
			continue;
		}
		out += c;
		i++;
	}
	return { value: out, end: text.length };
}

function parseSingleQuoted(text: string): { value: string; end: number } {
	let out = '';
	let i = 1;
	while (i < text.length) {
		const c = text[i] ?? '';
		if (c === "'") {
			if (text[i + 1] === "'") {
				out += "'";
				i += 2;
				continue;
			}
			return { value: out, end: i + 1 };
		}
		out += c;
		i++;
	}
	return { value: out, end: text.length };
}

/** A scalar written on one logical line (continuation lines already folded in). */
function parseScalar(text: string): string | null {
	const s = text.trim();
	if (s.startsWith('"')) return parseDoubleQuoted(s).value;
	if (s.startsWith("'")) return parseSingleQuoted(s).value;
	const plain = stripComment(s).trim();
	if (plain === '' || plain === '~' || plain === 'null' || plain === 'Null' || plain === 'NULL') return null;
	return plain;
}

/** Splits the inside of `[a, "b, c", d]` into items. */
function parseFlowList(text: string): string[] {
	const s = text.trim();
	const inner = s.slice(1, s.lastIndexOf(']') > 0 ? s.lastIndexOf(']') : s.length);
	const items: string[] = [];
	let i = 0;
	while (i < inner.length) {
		while (i < inner.length && /[\s,]/.test(inner[i] ?? '')) i++;
		if (i >= inner.length) break;
		const c = inner[i];
		if (c === '"' || c === "'") {
			const parsed = c === '"' ? parseDoubleQuoted(inner.slice(i)) : parseSingleQuoted(inner.slice(i));
			items.push(parsed.value);
			i += parsed.end;
			while (i < inner.length && inner[i] !== ',') i++;
			continue;
		}
		let j = i;
		while (j < inner.length && inner[j] !== ',') j++;
		const value = parseScalar(inner.slice(i, j));
		if (value !== null) items.push(value);
		i = j;
	}
	return items;
}

function parseBlockScalar(header: string, lines: string[]): string {
	const literal = header.startsWith('|');
	const keep = header.includes('+');
	const nonBlank = lines.filter((l) => l.trim() !== '');
	const indent = nonBlank.length > 0 ? Math.min(...nonBlank.map(indentOf)) : 0;
	const stripped = lines.map((l) => l.slice(Math.min(indent, indentOf(l))));
	let value: string;
	if (literal) {
		value = stripped.join('\n');
	} else {
		value = '';
		let blank = 0;
		for (const line of stripped) {
			if (line.trim() === '') {
				blank++;
				continue;
			}
			if (value !== '') value += blank > 0 ? '\n'.repeat(blank) : ' ';
			blank = 0;
			value += line;
		}
	}
	return keep ? value : value.replace(/\n+$/, '');
}

function parseList(lines: string[]): string[] {
	const items: string[][] = [];
	for (const line of lines) {
		if (line.trim() === '' || line.trim().startsWith('#')) continue;
		const m = /^[ \t]*-(?:[ \t]+(.*)|[ \t]*)$/.exec(line);
		if (m) items.push([m[1] ?? '']);
		else items[items.length - 1]?.push(line);
	}
	const out: string[] = [];
	for (const parts of items) {
		const value = parseScalar(foldLines(parts));
		if (value !== null) out.push(value);
	}
	return out;
}

function parseValue(rest: string, block: string[]): FrontValue | null {
	const first = rest.trim();
	const nonBlank = block.filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
	if (first === '' || first.startsWith('#')) {
		const head = nonBlank[0];
		if (head === undefined) return null;
		if (/^[ \t]*-(?:[ \t]|$)/.test(head)) return parseList(block);
		if (KEY_LINE.test(head.trim())) return null; // a nested map
		return parseScalar(foldLines(block));
	}
	if (/^[|>][+-]?\d*[ \t]*(?:#.*)?$/.test(first)) return parseBlockScalar(first, block);
	if (first.startsWith('[')) return parseFlowList([first, ...block.map((l) => l.trim())].join(' '));
	if (first.startsWith('{')) return null;
	if (first.startsWith('"') || first.startsWith("'")) {
		return parseScalar(foldLines([first, ...block]));
	}
	return parseScalar(foldLines([stripComment(first), ...block.map(stripComment)]));
}

/** Reads the top-level fields of a front matter block. Later duplicates win. */
export function parseFrontMatter(yaml: string): FrontMatter {
	const lines = normalizeText(yaml).split('\n');
	const out: FrontMatter = {};
	let i = 0;
	while (i < lines.length) {
		const line = lines[i] ?? '';
		i++;
		if (line.trim() === '' || line.startsWith('#') || indentOf(line) > 0) continue;
		const m = KEY_LINE.exec(line);
		if (!m) continue;
		const key = unquoteKey(m[1] ?? '');
		const block: string[] = [];
		while (i < lines.length) {
			const next = lines[i] ?? '';
			if (next.trim() !== '' && indentOf(next) === 0 && !/^-(?:[ \t]|$)/.test(next)) break;
			block.push(next);
			i++;
		}
		while (block.length > 0 && (block[block.length - 1] ?? '').trim() === '') block.pop();
		const value = parseValue(m[2] ?? '', block);
		if (value !== null && key !== '' && key !== '__proto__') out[key] = value;
	}
	return out;
}

/** A single string field, or null when it is missing, empty or a list. */
export function stringField(data: FrontMatter, key: string): string | null {
	const value = Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined;
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed === '' ? null : trimmed;
}

/** A list field; a single string counts as a list of one. */
export function listField(data: FrontMatter, key: string): string[] {
	const value = Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined;
	if (typeof value === 'string') return value.trim() === '' ? [] : [value.trim()];
	if (Array.isArray(value)) return value.map((v) => v.trim()).filter((v) => v !== '');
	return [];
}
