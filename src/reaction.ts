/**
 * Reactions (SPEC §1): one emoji and nothing else, at most 8 characters and
 * 32 bytes, with no letters, digits or spaces.
 */

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🙏', '🎉', '👀'] as const;

const FORBIDDEN = /[\p{L}\p{N}\p{Z}\s\p{Cc}]/u;
// Joiners, variation selectors and the keycap mark are listed apart from the
// classes, since they combine with the character before them.
const EMOJI_PART = /^(?:[\p{Extended_Pictographic}\p{Emoji_Component}\p{Emoji}]|\u200d|\ufe0e|\ufe0f|\u20e3)$/u;
const EMOJI_BASE = /[\p{Extended_Pictographic}\p{Regional_Indicator}]|\u20e3/u;

function graphemeCount(value: string): number | null {
	if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return null;
	return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)).length;
}

export function isValidReaction(value: unknown): value is string {
	if (typeof value !== 'string' || value === '') return false;
	const points = Array.from(value);
	if (points.length > 8) return false;
	if (new TextEncoder().encode(value).length > 32) return false;
	if (FORBIDDEN.test(value)) return false;
	if (!points.every((p) => EMOJI_PART.test(p))) return false;
	if (!EMOJI_BASE.test(value)) return false;
	const graphemes = graphemeCount(value);
	return graphemes === null || graphemes === 1;
}
