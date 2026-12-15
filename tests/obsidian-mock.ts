/**
 * A small stand-in for the `obsidian` module, which only exists inside the app.
 * Tests replace `requestUrl` with their own answers.
 */

import { vi } from 'vitest';

export const requestUrl = vi.fn(() => {
	throw new Error('requestUrl was called without a mock answer');
});

export function setIcon(el: HTMLElement, icon: string): void {
	el.setAttribute('data-icon', icon);
}

export function setTooltip(el: HTMLElement, text: string): void {
	el.setAttribute('aria-label', text);
}

export function normalizePath(path: string): string {
	return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
}

export const Platform = { isMobile: false, isDesktop: true };

export class Notice {
	constructor(public message: string) {}
	hide(): void {}
}
