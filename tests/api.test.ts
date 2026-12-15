import { requestUrl, type RequestUrlParam } from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotifierClient, NotifierError } from '../src/api';
import { fetchRemotePage, MAX_PAGE_BYTES } from '../src/fetch';
import { response } from './helpers';

const mock = vi.mocked(requestUrl);

function lastRequest(): RequestUrlParam {
	const arg = mock.mock.calls.at(-1)?.[0];
	if (!arg || typeof arg === 'string') throw new Error('no request');
	return arg;
}

function answer(status: number, body: unknown, headers?: Record<string, string>): void {
	mock.mockImplementation(() => Promise.resolve(response(status, body, headers)) as ReturnType<typeof requestUrl>);
}

beforeEach(() => {
	mock.mockReset();
});

describe('NotifierClient', () => {
	const client = new NotifierClient('https://ann.example/notifier/', ' secret ');

	it('reads the status with the key as a bearer token', async () => {
		answer(200, { version: '0.1.0', site: 'https://ann.example/', notifier: 'https://ann.example/notifier', writes: 'obsidian', pending: 2 });
		const status = await client.status();
		expect(status).toEqual({
			version: '0.1.0',
			site: 'https://ann.example/',
			notifier: 'https://ann.example/notifier',
			writes: 'obsidian',
			pending: 2,
		});
		const req = lastRequest();
		expect(req.url).toBe('https://ann.example/notifier/api/status');
		expect(req.method).toBe('GET');
		expect(req.headers?.Authorization).toBe('Bearer secret');
		expect(req.throw).toBe(false);
	});

	it('treats any writes value but "obsidian" as "server"', async () => {
		answer(200, { writes: 'something', pending: -3 });
		expect(await client.status()).toMatchObject({ writes: 'server', pending: 0 });
	});

	it('reads notices and leaves out malformed ones', async () => {
		answer(200, {
			notices: [
				{
					id: '6f1c0a2d9e4b7c31',
					kind: 'comment',
					source: 'https://ben.example/c.md',
					target: 'https://ann.example/p.md',
					post: 'https://ann.example/p.md',
					title: 'Re: P',
					author: 'Ben',
					words: 'Me too!',
					reaction: null,
					published: 'Tue, 15 Dec 2026 14:05:00 GMT',
					received: '2026-12-15T14:05:09Z',
				},
				{ id: 'a1', kind: 'answer', source: 'https://cat.example/a.md', target: 'https://ben.example/c.md', post: 'https://x.example/' },
				{ id: 'bad', kind: 'nonsense', source: 'https://x.example/' },
				{ kind: 'comment', source: 'https://x.example/' },
				'junk',
			],
		});
		const notices = await client.notices();
		expect(notices.map((n) => n.id)).toEqual(['6f1c0a2d9e4b7c31', 'a1']);
		expect(notices[0]?.words).toBe('Me too!');
		expect(notices[1]?.post).toBeNull();
		expect(lastRequest().url).toBe('https://ann.example/notifier/api/notices');
	});

	it('sends decisions as JSON', async () => {
		answer(200, { ok: true });
		await client.decide('6f1c0a2d9e4b7c31', 'approve');
		const req = lastRequest();
		expect(req.url).toBe('https://ann.example/notifier/api/decide');
		expect(req.method).toBe('POST');
		expect(req.contentType).toBe('application/json');
		expect(JSON.parse(String(req.body))).toEqual({ id: '6f1c0a2d9e4b7c31', decision: 'approve' });
	});

	it('reports a notice already decided as 404', async () => {
		answer(404, { error: 'No such notice.' });
		await expect(client.decide('x', 'deny')).rejects.toMatchObject({ status: 404, message: 'No such notice.' });
	});

	it('reads approved items after a seq', async () => {
		answer(200, {
			items: [
				{ seq: 13, action: 'add', post: 'https://ann.example/p.md', comment: 'https://ben.example/c.md', at: '2026-12-15T14:07:30Z' },
				{ seq: 14, action: 'remove', post: 'https://ann.example/p.md', comment: 'https://cat.example/c.md' },
				{ seq: 'x', action: 'add', post: 'p', comment: 'c' },
				{ seq: 15, action: 'edit', post: 'p', comment: 'c' },
			],
			next: 14,
		});
		const page = await client.approved(12);
		expect(lastRequest().url).toBe('https://ann.example/notifier/api/approved?since=12');
		expect(page.next).toBe(14);
		expect(page.items.map((i) => [i.seq, i.action])).toEqual([
			[13, 'add'],
			[14, 'remove'],
		]);
		expect(page.items[1]?.at).toBeNull();
	});

	it('falls back to the highest seq when next is missing', async () => {
		answer(200, { items: [{ seq: 7, action: 'add', post: 'p', comment: 'c' }] });
		expect((await client.approved(3)).next).toBe(7);
		answer(200, { items: [] });
		expect((await client.approved(9)).next).toBe(9);
	});

	it('asks the notifier to send notices for a page', async () => {
		answer(202, { ok: true });
		await client.send('https://ann.example/2026/12/15/re-ben.md');
		const req = lastRequest();
		expect(req.url).toBe('https://ann.example/notifier/api/send');
		expect(JSON.parse(String(req.body))).toEqual({ page: 'https://ann.example/2026/12/15/re-ben.md' });
	});

	it('explains a wrong key, other errors, and no connection', async () => {
		answer(401, { error: 'nope' });
		await expect(client.status()).rejects.toThrow('The notifier did not accept the key.');
		answer(500, 'Internal error');
		await expect(client.status()).rejects.toThrow('The notifier answered 500.');
		answer(200, 'not json');
		await expect(client.status()).rejects.toThrow('does not understand');
		mock.mockImplementation(() => Promise.reject(new Error('ECONNREFUSED')) as ReturnType<typeof requestUrl>);
		await expect(client.status()).rejects.toThrow("Can't reach the notifier.");
		await expect(client.status()).rejects.toBeInstanceOf(NotifierError);
	});

	it('refuses to start without an http(s) address or a key', () => {
		expect(() => new NotifierClient('ftp://ann.example/notifier', 'k')).toThrow(NotifierError);
		expect(() => new NotifierClient('https://ann.example/notifier', ' ')).toThrow(NotifierError);
	});
});

describe('fetchRemotePage', () => {
	it('sends no key and keeps at most 512 KiB', async () => {
		answer(200, 'x'.repeat(MAX_PAGE_BYTES + 100), { 'Content-Type': 'text/markdown' });
		const page = await fetchRemotePage('https://ben.example/c.md');
		expect(page.text.length).toBe(MAX_PAGE_BYTES);
		expect(page.contentType).toBe('text/markdown');
		const req = lastRequest();
		expect(req.headers?.Authorization).toBeUndefined();
		expect(req.method).toBe('GET');
	});

	it('gives the status of pages that are gone', async () => {
		answer(410, 'Gone');
		expect(await fetchRemotePage('https://ben.example/c.md')).toEqual({ status: 410, text: '', contentType: '' });
	});
});
