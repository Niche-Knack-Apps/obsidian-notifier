/**
 * The conversation box shown under a post, in editing and reading view. It is
 * read-only, set apart from the writer's own words, and never written to the file.
 */

import { setIcon } from 'obsidian';
import { hostOf } from './addresses';
import type { ConversationStore } from './gather';
import { externalLink, renderPlainText, renderSafeMarkdown } from './safe-markdown';
import type { ReactionCount, Thread, ThreadComment } from './thread';

export const CONVERSATION_LABEL = 'Comments from others: not part of your post';
/** Replies deeper than this are not indented further. */
const MAX_INDENT = 5;

export interface ConversationHost {
	store: ConversationStore;
	/** The post's addresses for a note, or an empty list when the note isn't in the site folder. */
	postAddresses(path: string): string[];
	/** The note's `comments` list as it is now. */
	commentsFor(path: string): string[];
}

export function formatDate(ms: number): string {
	return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function renderReactions(parent: HTMLElement, reactions: ReactionCount[]): void {
	if (reactions.length === 0) return;
	const row = parent.createDiv({ cls: 'notifier-reactions' });
	for (const reaction of reactions) {
		row.createSpan({
			cls: 'notifier-reaction',
			text: `${reaction.emoji} ${reaction.count}`,
			attr: { title: reaction.authors.join(', '), 'aria-label': `${reaction.emoji} from ${reaction.authors.join(', ')}` },
		});
	}
}

function renderComment(parent: HTMLElement, comment: ThreadComment, depth: number): void {
	const item = parent.createDiv({ cls: 'notifier-comment' });
	const meta = item.createDiv({ cls: 'notifier-comment-meta' });
	meta.createSpan({ cls: 'notifier-author', text: comment.author ?? hostOf(comment.address) });
	if (comment.kind === 'mention') meta.createSpan({ cls: 'notifier-kind', text: 'mentioned this' });
	if (comment.date !== null) {
		meta.createSpan({ cls: 'notifier-date', text: formatDate(comment.date), attr: { title: new Date(comment.date).toUTCString() } });
	}
	externalLink(meta, comment.address, 'Open').addClass('notifier-open');

	const words = item.createDiv({ cls: 'notifier-words' });
	if (comment.format === 'markdown') renderSafeMarkdown(words, comment.words, { base: comment.address });
	else renderPlainText(words, comment.words);

	renderReactions(item, comment.reactions);

	if (comment.replies.length > 0) {
		const replies = item.createDiv({ cls: depth < MAX_INDENT ? 'notifier-replies' : 'notifier-replies notifier-replies-flat' });
		for (const reply of comment.replies) renderComment(replies, reply, depth + 1);
	}
}

/** Fills `parent` with a conversation. */
export function renderThread(parent: HTMLElement, thread: Thread): void {
	renderReactions(parent, thread.reactions);
	if (thread.comments.length === 0 && thread.reactions.length === 0) {
		parent.createDiv({ cls: 'notifier-muted', text: 'No comments to show.' });
	}
	const list = parent.createDiv({ cls: 'notifier-thread' });
	for (const comment of thread.comments) renderComment(list, comment, 0);
	if (thread.leftOut > 0) {
		const count = thread.leftOut === 1 ? '1 address' : `${thread.leftOut} addresses`;
		parent.createDiv({
			cls: 'notifier-muted',
			text: `${count} left out: not readable, or no longer answering this post.`,
		});
	}
}

/**
 * Builds the conversation box into `box` and loads the conversation for
 * `comments`. The refresh button reads the note's list again and fetches anew.
 */
export function mountConversation(box: HTMLElement, host: ConversationHost, path: string, comments: string[]): void {
	box.empty();
	box.addClass('notifier-conversation');
	box.setAttr('contenteditable', 'false');
	box.setAttr('role', 'region');
	box.setAttr('aria-label', CONVERSATION_LABEL);

	const header = box.createDiv({ cls: 'notifier-conversation-header' });
	header.createDiv({
		cls: 'notifier-conversation-label',
		text: CONVERSATION_LABEL,
		attr: { role: 'heading', 'aria-level': '2' },
	});
	const refresh = header.createEl('button', {
		cls: 'clickable-icon notifier-refresh',
		attr: { 'aria-label': 'Refresh comments', type: 'button' },
	});
	setIcon(refresh, 'refresh-cw');
	const body = box.createDiv({ cls: 'notifier-conversation-body' });

	let generation = 0;
	const load = (force: boolean): void => {
		const current = ++generation;
		body.empty();
		const posts = host.postAddresses(path);
		if (posts.length === 0) {
			body.createDiv({
				cls: 'notifier-muted',
				text: "Can't tell this note's web address. Set the site address and the pages folder in the Notifier settings.",
			});
			return;
		}
		body.createDiv({ cls: 'notifier-muted', text: 'Loading comments…' });
		const list = force ? host.commentsFor(path) : comments;
		host.store.load(posts, list, force).then(
			(thread) => {
				if (current !== generation) return;
				body.empty();
				renderThread(body, thread);
			},
			() => {
				if (current !== generation) return;
				body.empty();
				body.createDiv({ cls: 'notifier-muted', text: "Couldn't load the comments." });
			},
		);
	};

	refresh.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		load(true);
	});
	load(false);
}
