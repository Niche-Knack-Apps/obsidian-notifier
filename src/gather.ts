/**
 * Fetching the pages a post lists and caching the conversation per post.
 */

import { normalizeAddress } from './addresses';
import { parsePage, type RemotePage } from './page';
import { buildThread, type Thread } from './thread';

/** SPEC §2: a post lists at most 500 addresses. */
export const MAX_ADDRESSES = 500;
/** How many pages are fetched at once. */
export const CONCURRENCY = 6;
/** Conversations are kept this long before they are fetched again. */
export const CACHE_MS = 10 * 60 * 1000;

export interface FetchedPage {
	status: number;
	text: string;
	contentType: string;
}

export type PageFetcher = (address: string) => Promise<FetchedPage>;

/** Distinct, normalized addresses from a `comments` list, at most 500, never the post itself. */
export function listedAddresses(postAddresses: string[], comments: string[]): string[] {
	const post = new Set(postAddresses.map((a) => normalizeAddress(a)));
	const out: string[] = [];
	const seen = new Set<string>();
	for (const entry of comments) {
		const address = normalizeAddress(entry);
		if (address === null || seen.has(address) || post.has(address)) continue;
		seen.add(address);
		out.push(address);
		if (out.length >= MAX_ADDRESSES) break;
	}
	return out;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const results: R[] = new Array<R>(items.length);
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index] as T);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
	return results;
}

/** Fetches every listed page and rebuilds the conversation. Pages that can't be read are left out. */
export async function gatherThread(postAddresses: string[], comments: string[], fetcher: PageFetcher): Promise<Thread> {
	const addresses = listedAddresses(postAddresses, comments);
	const pages = await mapLimit(addresses, CONCURRENCY, async (address): Promise<RemotePage | null> => {
		try {
			const response = await fetcher(address);
			if (response.status < 200 || response.status >= 300) return null;
			return parsePage(address, response.text, response.contentType);
		} catch {
			return null;
		}
	});
	return buildThread(
		postAddresses,
		pages.filter((page): page is RemotePage => page !== null),
		addresses.length,
	);
}

interface CacheEntry {
	at: number;
	thread: Promise<Thread>;
}

/** Conversations per post, kept for 10 minutes. Requests for the same post share one fetch. */
export class ConversationStore {
	private readonly entries = new Map<string, CacheEntry>();

	constructor(
		private readonly fetcher: PageFetcher,
		private readonly ttl = CACHE_MS,
		private readonly now: () => number = () => Date.now(),
	) {}

	static key(postAddresses: string[], comments: string[]): string {
		return [postAddresses[0] ?? '', ...listedAddresses(postAddresses, comments).sort()].join('\n');
	}

	load(postAddresses: string[], comments: string[], refresh = false): Promise<Thread> {
		const key = ConversationStore.key(postAddresses, comments);
		const time = this.now();
		for (const [k, entry] of this.entries) {
			if (time - entry.at >= this.ttl) this.entries.delete(k);
		}
		const hit = this.entries.get(key);
		if (hit && !refresh) return hit.thread;
		const thread = gatherThread(postAddresses, comments, this.fetcher);
		this.entries.set(key, { at: time, thread });
		thread.catch(() => this.entries.delete(key));
		return thread;
	}

	clear(): void {
		this.entries.clear();
	}
}
