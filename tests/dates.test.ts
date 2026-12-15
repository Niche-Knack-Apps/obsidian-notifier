import { describe, expect, it } from 'vitest';
import { parseDate } from '../src/dates';

describe('parseDate', () => {
	it('reads RFC 822 dates', () => {
		expect(parseDate('Tue, 15 Dec 2026 14:05:00 GMT')).toBe(Date.UTC(2026, 11, 15, 14, 5));
		expect(parseDate('15 Dec 2026 14:05 +0100')).toBe(Date.UTC(2026, 11, 15, 13, 5));
		expect(parseDate('Tue, 15 Dec 26 14:05:00 EST')).toBe(Date.UTC(2026, 11, 15, 19, 5));
		expect(parseDate(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)).toUTCString())).toBe(Date.UTC(2026, 0, 2, 3, 4, 5));
	});

	it('reads RFC 3339 dates and plain days', () => {
		expect(parseDate('2026-12-15T14:05:00Z')).toBe(Date.UTC(2026, 11, 15, 14, 5));
		expect(parseDate('2026-12-15T14:05:00.250-05:00')).toBe(Date.UTC(2026, 11, 15, 19, 5, 0, 250));
		expect(parseDate('2026-12-15')).toBe(Date.UTC(2026, 11, 15));
	});

	it('rejects anything else', () => {
		for (const bad of ['', 'yesterday', '2026-02-30', '2026-13-01', '32 Dec 2026 10:00 GMT', 'Tue, 15 Foo 2026 14:05:00 GMT', null, 5]) {
			expect(parseDate(bad)).toBeNull();
		}
	});
});
