import type { RequestUrlResponse } from 'obsidian';

/** A response shaped like the one `requestUrl` gives. */
export function response(status: number, body: unknown, headers: Record<string, string> = {}): RequestUrlResponse {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	const bytes = new TextEncoder().encode(text);
	return {
		status,
		headers,
		text,
		get json() {
			return JSON.parse(text) as unknown;
		},
		arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
	};
}

/** A Markdown page with front matter. */
export function page(fields: Record<string, string>, body: string): string {
	const lines = Object.entries(fields).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
	return `---\n${lines.join('\n')}\n---\n\n${body}\n`;
}
