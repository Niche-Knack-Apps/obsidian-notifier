/**
 * Modals asking for the page to comment on or react to.
 */

import { App, Modal, Setting, type TextComponent } from 'obsidian';
import { normalizeAddress } from './addresses';
import { isValidReaction, QUICK_REACTIONS } from './reaction';

const BAD_ADDRESS = 'Enter an address that starts with https:// or http://.';

function addressField(container: HTMLElement, onEnter: () => void): { read: () => string } {
	let input: TextComponent | null = null;
	new Setting(container)
		.setName('Page address')
		.addText((text) => {
			input = text;
			text.setPlaceholder('https://ann.example/2026/12/14/post.md');
			text.inputEl.addClass('notifier-address-input');
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					onEnter();
				}
			});
		});
	return { read: () => input?.getValue().trim() ?? '' };
}

/** "New comment on a page…": asks for the address. */
export class CommentModal extends Modal {
	constructor(
		app: App,
		private readonly onSubmit: (address: string) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle('New comment on a page');
		const error = createDiv({ cls: 'notifier-error' });
		const submit = (): void => {
			const address = normalizeAddress(field.read());
			if (!address) {
				error.setText(BAD_ADDRESS);
				return;
			}
			this.close();
			this.onSubmit(address);
		};
		const field = addressField(this.contentEl, submit);
		this.contentEl.appendChild(error);
		new Setting(this.contentEl).addButton((button) => button.setButtonText('Write comment').setCta().onClick(submit));
		window.setTimeout(() => this.contentEl.querySelector('input')?.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** "React to a page…": asks for the address and an emoji. */
export class ReactionModal extends Modal {
	private emoji: string = QUICK_REACTIONS[0];

	constructor(
		app: App,
		private readonly onSubmit: (address: string, emoji: string) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle('React to a page');
		const error = createDiv({ cls: 'notifier-error' });
		const submit = (): void => {
			const address = normalizeAddress(field.read());
			if (!address) {
				error.setText(BAD_ADDRESS);
				return;
			}
			if (!isValidReaction(this.emoji)) {
				error.setText('A reaction is one emoji.');
				return;
			}
			this.close();
			this.onSubmit(address, this.emoji);
		};
		const field = addressField(this.contentEl, submit);

		const choices = this.contentEl.createDiv({ cls: 'notifier-emoji-choices' });
		const buttons: HTMLButtonElement[] = [];
		let other: TextComponent | null = null;
		const select = (emoji: string): void => {
			this.emoji = emoji;
			for (const b of buttons) b.toggleClass('is-active', b.dataset.emoji === emoji);
			error.setText('');
		};
		for (const emoji of QUICK_REACTIONS) {
			const button = choices.createEl('button', {
				cls: 'notifier-emoji',
				text: emoji,
				attr: { type: 'button', 'aria-label': `React with ${emoji}`, 'data-emoji': emoji },
			});
			button.addEventListener('click', () => {
				other?.setValue('');
				select(emoji);
			});
			buttons.push(button);
		}
		new Setting(this.contentEl)
			.setName('Other emoji')
			.addText((text) => {
				other = text;
				text.setPlaceholder('🚀');
				text.onChange((value) => {
					const trimmed = value.trim();
					if (trimmed === '') {
						select(QUICK_REACTIONS[0]);
					} else if (isValidReaction(trimmed)) {
						select(trimmed);
					} else {
						this.emoji = trimmed;
						for (const b of buttons) b.removeClass('is-active');
						error.setText('A reaction is one emoji.');
					}
				});
			});
		this.contentEl.appendChild(error);
		new Setting(this.contentEl).addButton((button) => button.setButtonText('React').setCta().onClick(submit));
		select(this.emoji);
		window.setTimeout(() => this.contentEl.querySelector('input')?.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
