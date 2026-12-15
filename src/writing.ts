/**
 * Writing comments and reactions as notes (SPEC §1).
 */

import { normalizeFolder } from './addresses';
import { parseFrontMatter, splitFrontMatter, stringField } from './frontmatter';
import { looksLikeHtml } from './page';

export const SLUG_MAX = 60;
const TITLE_MAX = 200;

/** Lowercase a-z, 0-9 and hyphens, at most 60 characters. */
export function slugify(text: string, max = SLUG_MAX): string {
	const slug = text
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, max)
		.replace(/-+$/, '');
	return slug || 'page';
}

/** `slug`, or `slug-2`, `slug-3`, … when taken; never longer than `max`. */
export function uniqueSlug(slug: string, taken: (candidate: string) => boolean, max = SLUG_MAX): string {
	if (!taken(slug)) return slug;
	for (let n = 2; n < 10_000; n++) {
		const suffix = `-${n}`;
		const stem = slug.slice(0, max - suffix.length).replace(/-+$/, '');
		const candidate = `${stem}${suffix}`;
		if (!taken(candidate)) return candidate;
	}
	throw new Error('No free file name for this comment.');
}

/** `Re: <title>`, without doubling a `Re:` the title already has. */
export function replyTitle(title: string): string {
	const clean = title.replace(/\s+/g, ' ').trim();
	const m = /^re\s*:\s*/i.exec(clean);
	return `Re: ${m ? clean.slice(m[0].length) : clean}`.trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] === '#') {
			const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		}
		return ENTITIES[name.toLowerCase()] ?? whole;
	});
}

function cleanTitle(text: string): string {
	const one = text.replace(/\s+/g, ' ').trim();
	const points = Array.from(one);
	return points.length > TITLE_MAX ? `${points.slice(0, TITLE_MAX - 1).join('').trimEnd()}…` : one;
}

/**
 * The title of a page: front matter `title`, else the first `# ` heading, else the
 * HTML `<title>`, else the address.
 */
export function pageTitle(text: string, address: string, contentType = ''): string {
	if (!looksLikeHtml(text, contentType)) {
		const { yaml, body } = splitFrontMatter(text);
		const fromFrontMatter = yaml === null ? null : stringField(parseFrontMatter(yaml), 'title');
		if (fromFrontMatter) return cleanTitle(fromFrontMatter);
		const heading = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
		if (heading?.[1]) return cleanTitle(heading[1]);
	}
	const htmlTitle = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(text);
	if (htmlTitle?.[1]) {
		const title = cleanTitle(decodeEntities(htmlTitle[1]));
		if (title) return title;
	}
	return address;
}

/** A YAML double-quoted string. JSON's escapes are valid YAML; U+2028/2029 are escaped too. */
export function yamlString(value: string): string {
	return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Markdown link text with `\`, `[` and `]` escaped. */
export function linkText(text: string): string {
	return text.replace(/[\\[\]]/g, '\\$&');
}

/** A link destination. The address stays exactly as it is, since a notifier searches for it. */
export function linkDestination(address: string): string {
	return /[\s()<>]/.test(address) ? `<${address}>` : address;
}

export interface CommentNote {
	/** The title of the page answered. */
	title: string;
	/** The address of the page answered. */
	address: string;
	author: string;
	notifier: string;
	date: Date;
	reaction?: string;
}

/** The text of a new comment or reaction note. */
export function commentNote(note: CommentNote): string {
	const lines = ['---', `title: ${yamlString(replyTitle(note.title))}`];
	if (note.author.trim()) lines.push(`author: ${yamlString(note.author.trim())}`);
	lines.push(`inReplyTo: ${yamlString(note.address)}`);
	lines.push(`pubDate: ${yamlString(note.date.toUTCString())}`);
	lines.push(`notifier: ${yamlString(note.notifier)}`);
	if (note.reaction) lines.push(`reaction: ${yamlString(note.reaction)}`);
	lines.push('---', '');
	const link = `[${linkText(note.title)}](${linkDestination(note.address)})`;
	const body = note.reaction ? `${note.reaction} ${link}\n` : `Replying to ${link}\n\n`;
	return `${lines.join('\n')}\n${body}`;
}

function pad(n: number): string {
	return String(n).padStart(2, '0');
}

/** `YYYY/MM/DD` for the writer's own day. */
export function datePath(date: Date): string {
	return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/** The folder new comments for `date` go in: `<site folder>/<comments folder>/YYYY/MM/DD`. */
export function commentFolder(siteFolder: string, commentsFolder: string, date: Date): string {
	return [normalizeFolder(siteFolder), normalizeFolder(commentsFolder), datePath(date)].filter((p) => p !== '').join('/');
}
