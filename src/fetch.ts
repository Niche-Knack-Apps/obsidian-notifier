/**
 * Reading pages on other sites with Obsidian's `requestUrl`, which works on
 * desktop and mobile. Nothing personal is sent: no key, no cookies of ours.
 */

import { requestUrl, type RequestUrlResponse } from 'obsidian';
import type { FetchedPage } from './gather';

/** SPEC §3: read at most 512 KiB of each page. */
export const MAX_PAGE_BYTES = 512 * 1024;
/** SPEC §4.3 uses 10 seconds for reading a page; the same here. */
export const PAGE_TIMEOUT_MS = 10_000;

export class TimeoutError extends Error {
	constructor() {
		super('The request took too long.');
		this.name = 'TimeoutError';
	}
}

/** Settles with `promise`, or rejects with a TimeoutError after `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = window.setTimeout(() => reject(new TimeoutError()), ms);
		promise.then(
			(value) => {
				window.clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				window.clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			},
		);
	});
}

export function headerValue(headers: Record<string, string> | undefined, name: string): string | null {
	if (!headers) return null;
	const wanted = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === wanted) return value;
	}
	return null;
}

/** Decodes at most `maxBytes` of a response as UTF-8. */
export function responseText(response: RequestUrlResponse, maxBytes = MAX_PAGE_BYTES): string {
	const bytes = new Uint8Array(response.arrayBuffer);
	const slice = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
	return new TextDecoder('utf-8').decode(slice);
}

/**
 * Fetches a page on another site. `requestUrl` follows redirects itself and reads
 * the whole answer, so the 512 KiB limit is applied to what is kept, and a timer
 * gives up on slow pages.
 */
export async function fetchRemotePage(address: string): Promise<FetchedPage> {
	const response = await withTimeout(
		requestUrl({
			url: address,
			method: 'GET',
			headers: { Accept: 'text/markdown, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1' },
			throw: false,
		}),
		PAGE_TIMEOUT_MS,
	);
	const contentType = headerValue(response.headers, 'content-type') ?? '';
	if (response.status < 200 || response.status >= 300) {
		return { status: response.status, text: '', contentType };
	}
	return { status: response.status, text: responseText(response), contentType };
}
