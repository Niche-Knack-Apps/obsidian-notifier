/**
 * Editing view: the conversation as a CodeMirror block widget after the last
 * line. It is a decoration only, so it is never part of the document.
 */

import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import { editorInfoField } from 'obsidian';

export interface EditorHost {
	/** The note's `comments` list, from the metadata cache. */
	commentsFor(path: string): string[];
	/** Builds the conversation box into `el`. */
	mount(el: HTMLElement, path: string, comments: string[]): void;
	/** The editors this extension is running in. */
	editors: Set<EditorView>;
}

/** Ask the editors to look at the note's `comments` again. */
export const refreshConversation = StateEffect.define<null>();

class ConversationWidget extends WidgetType {
	constructor(
		private readonly host: EditorHost,
		readonly path: string,
		readonly comments: string[],
	) {
		super();
	}

	eq(other: ConversationWidget): boolean {
		return (
			other.path === this.path &&
			other.comments.length === this.comments.length &&
			other.comments.every((c, i) => c === this.comments[i])
		);
	}

	toDOM(): HTMLElement {
		const el = createDiv({ cls: 'notifier-conversation-widget' });
		this.host.mount(el, this.path, this.comments);
		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

function decorations(state: EditorState, host: EditorHost): DecorationSet {
	const file = state.field(editorInfoField, false)?.file;
	if (!file) return Decoration.none;
	const comments = host.commentsFor(file.path);
	if (comments.length === 0) return Decoration.none;
	const widget = Decoration.widget({
		widget: new ConversationWidget(host, file.path, comments),
		block: true,
		side: 1,
	});
	return Decoration.set([widget.range(state.doc.length)]);
}

export function conversationExtension(host: EditorHost): Extension {
	const field = StateField.define<DecorationSet>({
		create: (state) => decorations(state, host),
		update: (value, tr) =>
			tr.docChanged || tr.effects.some((e) => e.is(refreshConversation)) ? decorations(tr.state, host) : value,
		provide: (f) => EditorView.decorations.from(f),
	});
	const tracker = ViewPlugin.define((view) => {
		host.editors.add(view);
		return { destroy: () => host.editors.delete(view) };
	});
	return [field, tracker];
}

/** Rebuilds the widget in the editors showing `path` (all editors without it). */
export function refreshEditors(editors: Iterable<EditorView>, path?: string): void {
	for (const view of editors) {
		if (path !== undefined && view.state.field(editorInfoField, false)?.file?.path !== path) continue;
		view.dispatch({ effects: refreshConversation.of(null) });
	}
}
