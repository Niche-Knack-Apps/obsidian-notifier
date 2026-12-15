import { describe, expect, it } from 'vitest';
import { addressToNotePaths, normalizeAddress, noteToAddress, noteToAddresses, sameAddress } from '../src/addresses';

const SITE = 'https://ann.example';

describe('addressToNotePaths', () => {
	it('maps a page address to its note', () => {
		expect(addressToNotePaths('https://ann.example/2026/12/14/x.md', SITE, 'site')).toEqual(['site/2026/12/14/x.md']);
		expect(addressToNotePaths('https://ann.example/2026/12/14/x.md?a=1#top', `${SITE}/`, '/site/')).toEqual([
			'site/2026/12/14/x.md',
		]);
	});

	it('maps a folder address to index.md', () => {
		expect(addressToNotePaths('https://ann.example/', SITE, 'site')).toEqual(['site/index.md']);
		expect(addressToNotePaths('https://ann.example/notes/', SITE, 'site')).toEqual(['site/notes/index.md']);
	});

	it('also tries .md for an address without an extension', () => {
		expect(addressToNotePaths('https://ann.example/about', SITE, 'site')).toEqual(['site/about', 'site/about.md']);
	});

	it('works with the vault root as the pages folder and a site in a subfolder', () => {
		expect(addressToNotePaths('https://ann.example/blog/a.md', 'https://ann.example/blog/', '')).toEqual(['a.md']);
		expect(addressToNotePaths('https://ann.example/other/a.md', 'https://ann.example/blog/', '')).toEqual([]);
	});

	it('decodes percent-encoding', () => {
		expect(addressToNotePaths('https://ann.example/My%20Note.md', SITE, 'site')).toEqual(['site/My Note.md']);
	});

	it('gives nothing for other sites or odd paths', () => {
		expect(addressToNotePaths('https://ben.example/x.md', SITE, 'site')).toEqual([]);
		expect(addressToNotePaths('http://ann.example/x.md', SITE, 'site')).toEqual([]);
		expect(addressToNotePaths('https://ann.example/a%2Fb.md', SITE, 'site')).toEqual([]);
		expect(addressToNotePaths('https://ann.example/a//b.md', SITE, 'site')).toEqual([]);
		expect(addressToNotePaths('https://ann.example/x.md', 'not a site', 'site')).toEqual([]);
		expect(addressToNotePaths('ftp://ann.example/x.md', SITE, 'site')).toEqual([]);
	});
});

describe('noteToAddresses', () => {
	it('maps a note to its address', () => {
		expect(noteToAddress('site/2026/12/14/x.md', SITE, 'site')).toBe('https://ann.example/2026/12/14/x.md');
		expect(noteToAddresses('site/2026/12/14/x.md', SITE, 'site')).toEqual([
			'https://ann.example/2026/12/14/x.md',
			'https://ann.example/2026/12/14/x',
		]);
	});

	it('gives index.md its folder address too', () => {
		expect(noteToAddresses('site/index.md', SITE, 'site')).toEqual([
			'https://ann.example/index.md',
			'https://ann.example/',
			'https://ann.example/index',
		]);
	});

	it('encodes what must be encoded, and round-trips', () => {
		const address = noteToAddress('site/My Note #1?.md', SITE, 'site') ?? '';
		expect(address).toBe('https://ann.example/My%20Note%20%231%3F.md');
		expect(addressToNotePaths(address, SITE, 'site')).toEqual(['site/My Note #1?.md']);
	});

	it('gives nothing for notes outside the pages folder', () => {
		expect(noteToAddress('drafts/x.md', SITE, 'site')).toBeNull();
		expect(noteToAddress('sitemap/x.md', SITE, 'site')).toBeNull();
		expect(noteToAddress('site/x.md', '', 'site')).toBeNull();
	});
});

describe('comparing addresses', () => {
	it('compares after parsing, without the fragment', () => {
		expect(sameAddress('https://Ann.Example/x.md#c1', 'https://ann.example/x.md')).toBe(true);
		expect(sameAddress('https://ann.example/x.md', 'https://ann.example/y.md')).toBe(false);
		expect(normalizeAddress('mailto:a@b.example')).toBeNull();
		expect(normalizeAddress('../b.md', 'https://a.example/x/y.md')).toBe('https://a.example/b.md');
	});
});
