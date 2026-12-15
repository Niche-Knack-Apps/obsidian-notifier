/**
 * The Notifier side panel: notices waiting for a decision, and approvals not
 * written yet.
 */

import { ItemView, setIcon, type WorkspaceLeaf } from 'obsidian';
import { hostOf, parseHttpUrl } from './addresses';
import type { NotifierNotice } from './api';
import type NotifierPlugin from './main';
import { externalLink } from './safe-markdown';

export const VIEW_TYPE_NOTICES = 'notifier-notices';

function kindLabel(notice: NotifierNotice): string {
	switch (notice.kind) {
		case 'comment':
			return 'comment';
		case 'reaction':
			return notice.reaction ? `reaction ${notice.reaction}` : 'reaction';
		case 'mention':
			return 'mention';
		case 'answer':
			return 'answer to your comment';
	}
}

function timeText(ms: number): string {
	return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** The path part of an address, for showing it short. */
function shortAddress(address: string): string {
	const url = parseHttpUrl(address);
	return url ? `${url.host}${url.pathname}` : address;
}

export class NoticesView extends ItemView {
	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: NotifierPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_NOTICES;
	}

	getDisplayText(): string {
		return 'Notifier';
	}

	getIcon(): string {
		return 'bell';
	}

	async onOpen(): Promise<void> {
		this.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	render(): void {
		const root = this.contentEl;
		const state = this.plugin.state;
		root.empty();
		root.addClass('notifier-panel');

		const header = root.createDiv({ cls: 'notifier-panel-header' });
		header.createDiv({ cls: 'notifier-panel-title', text: 'Notifier' });
		const check = header.createEl('button', {
			cls: 'clickable-icon',
			attr: { 'aria-label': 'Check for notices now', type: 'button' },
		});
		setIcon(check, 'refresh-cw');
		check.disabled = state.checking;
		check.addEventListener('click', () => void this.plugin.checkNow());

		const status = root.createDiv({ cls: 'notifier-panel-status' });
		if (!this.plugin.isConfigured()) {
			status.setText('Add the notifier address and key in the Notifier settings.');
			return;
		}
		if (state.checking && state.checkedAt === null) status.setText('Checking…');
		else if (state.error) {
			status.addClass('notifier-error');
			status.setText(
				state.nextCheckAt ? `${state.error} Trying again at ${timeText(state.nextCheckAt)}.` : state.error,
			);
		} else if (state.checkedAt !== null) status.setText(`Checked at ${timeText(state.checkedAt)}.`);

		const list = root.createDiv({ cls: 'notifier-notices' });
		if (state.notices.length === 0 && !state.error && state.checkedAt !== null) {
			list.createDiv({ cls: 'notifier-muted', text: 'Nothing waiting.' });
		}
		for (const notice of state.notices) this.renderNotice(list, notice);

		const notWritten = this.plugin.notWritten();
		if (notWritten.length > 0) {
			const section = root.createDiv({ cls: 'notifier-not-written' });
			section.createDiv({ cls: 'notifier-section-title', text: 'Not written yet' });
			section.createDiv({
				cls: 'notifier-muted',
				text: 'Approved, but not in a note yet. Tried again at every check.',
			});
			for (const entry of notWritten) {
				const row = section.createDiv({ cls: 'notifier-not-written-item' });
				row.createDiv({
					text: `${entry.item.action === 'add' ? 'Add' : 'Remove'} ${shortAddress(entry.item.comment)}`,
				});
				row.createDiv({ cls: 'notifier-muted', text: `Post: ${shortAddress(entry.item.post)}` });
				row.createDiv({ cls: 'notifier-muted', text: entry.reason });
				const forget = row.createEl('button', { text: 'Forget', attr: { type: 'button' } });
				forget.addEventListener('click', () => void this.plugin.forgetNotWritten(entry.item.seq));
			}
		}
	}

	private renderNotice(parent: HTMLElement, notice: NotifierNotice): void {
		const card = parent.createDiv({ cls: 'notifier-notice' });
		const head = card.createDiv({ cls: 'notifier-notice-head' });
		head.createSpan({ cls: 'notifier-author', text: notice.author || hostOf(notice.source) });
		head.createSpan({ cls: 'notifier-kind', text: kindLabel(notice) });

		const about = card.createDiv({ cls: 'notifier-notice-post' });
		const target = notice.post ?? notice.target;
		const notePath = target ? this.plugin.notePathFor(target) : null;
		about.appendText(notice.post === null ? 'On: ' : 'Post: ');
		if (notePath) {
			const link = about.createEl('a', { cls: 'internal-link', text: notePath, href: '#' });
			link.addEventListener('click', (event) => {
				event.preventDefault();
				void this.app.workspace.openLinkText(notePath, '', false);
			});
		} else {
			about.appendText(target ? shortAddress(target) : 'unknown');
		}

		if (notice.title) card.createDiv({ cls: 'notifier-notice-title', text: notice.title });
		if (notice.words) card.createDiv({ cls: 'notifier-notice-words', text: notice.words });

		const actions = card.createDiv({ cls: 'notifier-notice-actions' });
		const source = parseHttpUrl(notice.source);
		if (source) externalLink(actions, source.href, 'Open');

		const buttons: HTMLButtonElement[] = [];
		const decide = (decision: 'approve' | 'deny' | 'dismiss'): void => {
			for (const b of buttons) b.disabled = true;
			void this.plugin.decide(notice, decision).finally(() => {
				for (const b of buttons) b.disabled = false;
			});
		};
		if (notice.post === null) {
			const dismiss = actions.createEl('button', { text: 'Dismiss', attr: { type: 'button' } });
			dismiss.addEventListener('click', () => decide('dismiss'));
			buttons.push(dismiss);
		} else {
			const approve = actions.createEl('button', { cls: 'mod-cta', text: 'Approve', attr: { type: 'button' } });
			approve.addEventListener('click', () => decide('approve'));
			const deny = actions.createEl('button', { text: 'Deny', attr: { type: 'button' } });
			deny.addEventListener('click', () => decide('deny'));
			buttons.push(approve, deny);
		}
	}
}
