/**
 * The notifier's API for writing apps (SPEC §6). Every call carries the key as a
 * bearer token and goes only to the notifier address in the settings.
 */

import { requestUrl, type RequestUrlResponse } from 'obsidian';
import { parseHttpUrl } from './addresses';
import { withTimeout } from './fetch';

export const API_TIMEOUT_MS = 15_000;

export type Writes = 'server' | 'obsidian';

export interface NotifierStatus {
	version: string;
	site: string;
	notifier: string;
	writes: Writes;
	pending: number;
}

export type NoticeKind = 'comment' | 'reaction' | 'mention' | 'answer';

export interface NotifierNotice {
	id: string;
	kind: NoticeKind;
	source: string;
	target: string;
	/** The post an approval adds to; null for an `answer`, which can only be dismissed. */
	post: string | null;
	title: string | null;
	author: string | null;
	words: string;
	reaction: string | null;
	published: string | null;
	received: string | null;
}

export type Decision = 'approve' | 'deny' | 'dismiss';

export interface ApprovedItem {
	seq: number;
	action: 'add' | 'remove';
	post: string;
	comment: string;
	at: string | null;
}

export interface ApprovedPage {
	items: ApprovedItem[];
	next: number;
}

export class NotifierError extends Error {
	constructor(
		message: string,
		readonly status: number | null,
	) {
		super(message);
		this.name = 'NotifierError';
	}
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

function int(value: unknown): number | null {
	return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

const NOTICE_KINDS: readonly NoticeKind[] = ['comment', 'reaction', 'mention', 'answer'];

const UNREADABLE = 'The notifier sent an answer this plugin does not understand.';

export function parseStatus(data: unknown): NotifierStatus {
	if (!isObject(data)) throw new NotifierError(UNREADABLE, null);
	return {
		version: str(data.version) ?? '',
		site: str(data.site) ?? '',
		notifier: str(data.notifier) ?? '',
		// Anything but "obsidian" means the plugin never edits notes.
		writes: data.writes === 'obsidian' ? 'obsidian' : 'server',
		pending: Math.max(0, int(data.pending) ?? 0),
	};
}

export function parseNotice(value: unknown): NotifierNotice | null {
	if (!isObject(value)) return null;
	const id = str(value.id);
	const source = str(value.source);
	const kind = NOTICE_KINDS.find((k) => k === value.kind);
	if (!id || !source || !kind) return null;
	return {
		id,
		kind,
		source,
		target: str(value.target) ?? '',
		post: kind === 'answer' ? null : str(value.post),
		title: str(value.title),
		author: str(value.author),
		words: str(value.words) ?? '',
		reaction: str(value.reaction),
		published: str(value.published),
		received: str(value.received),
	};
}

export function parseNotices(data: unknown): NotifierNotice[] {
	if (!isObject(data) || !Array.isArray(data.notices)) throw new NotifierError(UNREADABLE, null);
	return data.notices.map(parseNotice).filter((n): n is NotifierNotice => n !== null);
}

export function parseApproved(data: unknown, since: number): ApprovedPage {
	if (!isObject(data) || !Array.isArray(data.items)) throw new NotifierError(UNREADABLE, null);
	const items: ApprovedItem[] = [];
	for (const value of data.items) {
		if (!isObject(value)) continue;
		const seq = int(value.seq);
		const post = str(value.post);
		const comment = str(value.comment);
		const action = value.action === 'add' || value.action === 'remove' ? value.action : null;
		if (seq === null || !post || !comment || !action) continue;
		items.push({ seq, action, post, comment, at: str(value.at) });
	}
	const highest = items.reduce((max, item) => Math.max(max, item.seq), since);
	const next = int(data.next) ?? highest;
	return { items, next: Math.max(next, since) };
}

export class NotifierClient {
	private readonly base: string;

	/** Throws a NotifierError when the address is not an http(s) address or the key is empty. */
	constructor(address: string, private readonly key: string) {
		const url = parseHttpUrl(address);
		if (!url) throw new NotifierError('Set the notifier address in the settings.', null);
		if (!key.trim()) throw new NotifierError('Set the notifier key in the settings.', null);
		url.hash = '';
		url.search = '';
		this.base = url.href.replace(/\/+$/, '');
	}

	/** The full address of an API path, for example `status` → `https://ann.example/notifier/api/status`. */
	url(path: string): string {
		return `${this.base}/api/${path}`;
	}

	private async call(method: 'GET' | 'POST', path: string, body?: Json): Promise<unknown> {
		let response: RequestUrlResponse;
		try {
			response = await withTimeout(
				requestUrl({
					url: this.url(path),
					method,
					headers: { Authorization: `Bearer ${this.key.trim()}`, Accept: 'application/json' },
					contentType: body === undefined ? undefined : 'application/json',
					body: body === undefined ? undefined : JSON.stringify(body),
					throw: false,
				}),
				API_TIMEOUT_MS,
			);
		} catch {
			throw new NotifierError("Can't reach the notifier.", null);
		}
		let data: unknown = null;
		try {
			data = response.text ? (JSON.parse(response.text) as unknown) : null;
		} catch {
			data = null;
		}
		if (response.status === 401) throw new NotifierError('The notifier did not accept the key.', 401);
		if (response.status < 200 || response.status >= 300) {
			const message = isObject(data) ? str(data.error) : null;
			throw new NotifierError(message ?? `The notifier answered ${response.status}.`, response.status);
		}
		return data;
	}

	async status(): Promise<NotifierStatus> {
		return parseStatus(await this.call('GET', 'status'));
	}

	async notices(): Promise<NotifierNotice[]> {
		return parseNotices(await this.call('GET', 'notices'));
	}

	async decide(id: string, decision: Decision): Promise<void> {
		await this.call('POST', 'decide', { id, decision });
	}

	async approved(since: number): Promise<ApprovedPage> {
		const data = await this.call('GET', `approved?since=${encodeURIComponent(String(since))}`);
		return parseApproved(data, since);
	}

	async send(page: string): Promise<void> {
		await this.call('POST', 'send', { page });
	}
}
