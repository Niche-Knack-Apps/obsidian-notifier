/**
 * Addresses: comparing them (SPEC §3: "after URL parsing, without the fragment")
 * and mapping a site's addresses to notes in the vault and back.
 */

/** Parses an http(s) address, optionally relative to `base`. Anything else is null. */
export function parseHttpUrl(input: string, base?: string): URL | null {
	try {
		const url = base === undefined ? new URL(input.trim()) : new URL(input.trim(), base);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		return url;
	} catch {
		return null;
	}
}

/** The form addresses are compared in: parsed, http(s) only, without the fragment. */
export function normalizeAddress(input: unknown, base?: string): string | null {
	if (typeof input !== 'string' || input.trim() === '') return null;
	const url = parseHttpUrl(input, base);
	if (!url) return null;
	url.hash = '';
	return url.href;
}

/** A key for comparing list entries; entries that are not addresses compare as trimmed text. */
export function addressKey(input: string): string {
	return normalizeAddress(input) ?? input.trim();
}

export function sameAddress(a: string, b: string): boolean {
	return addressKey(a) === addressKey(b);
}

/** A vault folder setting as a clean relative path: no leading, trailing or doubled slashes. */
export function normalizeFolder(folder: string): string {
	return folder
		.trim()
		.replace(/\\/g, '/')
		.split('/')
		.filter((part) => part !== '' && part !== '.' && part !== '..')
		.join('/');
}

function siteBase(siteAddress: string): URL | null {
	const url = parseHttpUrl(siteAddress);
	if (!url) return null;
	url.hash = '';
	url.search = '';
	if (!url.pathname.endsWith('/')) url.pathname += '/';
	return url;
}

function joinFolder(folder: string, rel: string): string {
	return folder ? `${folder}/${rel}` : rel;
}

/**
 * The vault paths that may hold the page at `address`, most likely first.
 * `https://ann.example/2026/12/14/x.md` → `site/2026/12/14/x.md`; an address ending
 * in `/` → `…/index.md`; an address without an extension → `…/x`, then `…/x.md`.
 * Addresses outside the site give an empty list.
 */
export function addressToNotePaths(address: string, siteAddress: string, siteFolder: string): string[] {
	const base = siteBase(siteAddress);
	const url = parseHttpUrl(address);
	if (!base || !url) return [];
	if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return [];
	const segments = url.pathname.slice(base.pathname.length).split('/');
	const decoded: string[] = [];
	for (let i = 0; i < segments.length; i++) {
		const raw = segments[i] ?? '';
		let part: string;
		try {
			part = decodeURIComponent(raw);
		} catch {
			return [];
		}
		const isLast = i === segments.length - 1;
		if (part === '' && !isLast) return [];
		if (part === '.' || part === '..' || part.includes('/') || part.includes('\\')) return [];
		decoded.push(part);
	}
	const folder = normalizeFolder(siteFolder);
	const last = decoded[decoded.length - 1] ?? '';
	const rel = decoded.join('/');
	if (last === '') return [joinFolder(folder, `${rel}index.md`)];
	if (!/\.[^.]+$/.test(last)) return [joinFolder(folder, rel), joinFolder(folder, `${rel}.md`)];
	return [joinFolder(folder, rel)];
}

/**
 * The addresses a note in the site folder is published at. The first is its own
 * address (`site/2026/x.md` → `https://ann.example/2026/x.md`); the rest are other
 * addresses a reader may have used for the same page (without `.md`, or the folder
 * address for an `index.md`). Notes outside the site folder give an empty list.
 */
export function noteToAddresses(path: string, siteAddress: string, siteFolder: string): string[] {
	const base = siteBase(siteAddress);
	if (!base) return [];
	const folder = normalizeFolder(siteFolder);
	const clean = normalizeFolder(path);
	let rel: string;
	if (folder) {
		if (!clean.startsWith(`${folder}/`)) return [];
		rel = clean.slice(folder.length + 1);
	} else {
		rel = clean;
	}
	if (!rel) return [];
	const resolve = (relative: string): string | null => {
		const escaped = relative.replace(/%/g, '%25').replace(/\?/g, '%3F').replace(/#/g, '%23');
		try {
			return new URL(`./${escaped}`, base).href;
		} catch {
			return null;
		}
	};
	const out: string[] = [];
	const add = (relative: string): void => {
		const href = resolve(relative);
		if (href !== null && !out.includes(href)) out.push(href);
	};
	add(rel);
	if (rel.endsWith('.md')) {
		const stem = rel.slice(0, -3);
		const name = stem.split('/').pop() ?? '';
		if (name === 'index') add(stem.slice(0, -'index'.length));
		add(stem);
	}
	return out;
}

/** The note's own address, or null when the note is not in the site folder. */
export function noteToAddress(path: string, siteAddress: string, siteFolder: string): string | null {
	return noteToAddresses(path, siteAddress, siteFolder)[0] ?? null;
}

/** The host of an address, for showing who wrote something when no author is given. */
export function hostOf(address: string): string {
	return parseHttpUrl(address)?.host ?? address;
}
