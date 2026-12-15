/**
 * Dates in `pubDate` (SPEC §1): RFC 822/2822, RFC 3339, or `YYYY-MM-DD`.
 * Parsed by hand so every platform reads them the same way.
 */

const MONTHS: Record<string, number> = {
	jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
	jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Offsets in minutes for the zone names RFC 822 allows. Unknown names count as UTC. */
const ZONES: Record<string, number> = {
	UT: 0, UTC: 0, GMT: 0, Z: 0,
	EST: -300, EDT: -240, CST: -360, CDT: -300,
	MST: -420, MDT: -360, PST: -480, PDT: -420,
};

function build(
	year: number, month: number, day: number,
	hour = 0, minute = 0, second = 0, ms = 0, offsetMinutes = 0,
): number | null {
	if (month < 0 || month > 11 || day < 1 || day > 31) return null;
	if (hour > 23 || minute > 59 || second > 60) return null;
	const check = new Date(Date.UTC(year, month, day));
	if (check.getUTCDate() !== day) return null;
	const value = Date.UTC(year, month, day, hour, minute, Math.min(second, 59), ms) - offsetMinutes * 60_000;
	return Number.isFinite(value) ? value : null;
}

function numericOffset(zone: string): number {
	const m = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
	if (!m) return 0;
	const minutes = Number(m[2]) * 60 + Number(m[3]);
	return m[1] === '-' ? -minutes : minutes;
}

/** Milliseconds since the epoch, or null when the value is not a date this format accepts. */
export function parseDate(value: unknown): number | null {
	if (typeof value !== 'string') return null;
	const s = value.trim();
	if (!s) return null;

	let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
	if (m) return build(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

	m = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*([Zz]|[+-]\d{2}:?\d{2})?$/.exec(s);
	if (m) {
		const ms = m[7] ? Number(`0.${m[7]}`) * 1000 : 0;
		const zone = m[8] ?? 'Z';
		const offset = zone === 'Z' || zone === 'z' ? 0 : numericOffset(zone);
		return build(
			Number(m[1]), Number(m[2]) - 1, Number(m[3]),
			Number(m[4]), Number(m[5]), Number(m[6] ?? 0), Math.round(ms), offset,
		);
	}

	m = /^(?:[A-Za-z]{3,9},?\s+)?(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([A-Za-z]{1,5}|[+-]\d{4})?$/.exec(s);
	if (m) {
		const month = MONTHS[(m[2] ?? '').slice(0, 3).toLowerCase()];
		if (month === undefined) return null;
		let year = Number(m[3]);
		if ((m[3] ?? '').length === 2) year += year < 50 ? 2000 : 1900;
		const zone = m[7] ?? 'GMT';
		const offset = /^[+-]/.test(zone) ? numericOffset(zone) : (ZONES[zone.toUpperCase()] ?? 0);
		return build(year, month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0), 0, offset);
	}
	return null;
}
