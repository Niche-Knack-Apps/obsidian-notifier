import type { EditorView } from '@codemirror/view';
import {
	MarkdownRenderChild,
	MarkdownView,
	Notice,
	Platform,
	Plugin,
	TFile,
	TFolder,
	normalizePath,
	setIcon,
	setTooltip,
	type MarkdownPostProcessorContext,
} from 'obsidian';
import { addressToNotePaths, normalizeAddress, noteToAddress, noteToAddresses } from './addresses';
import { NotifierClient, NotifierError, type ApprovedItem, type Decision, type NotifierNotice, type NotifierStatus } from './api';
import { applyApproved, commentsList, type NotWritten, type PostNotes } from './approved';
import { mountConversation, type ConversationHost } from './conversation-view';
import { conversationExtension, refreshEditors, type EditorHost } from './editor-extension';
import { fetchRemotePage } from './fetch';
import { ConversationStore } from './gather';
import { CommentModal, ReactionModal } from './modals';
import { NoticesView, VIEW_TYPE_NOTICES } from './notices-view';
import { DEFAULT_SETTINGS, NotifierSettingTab, readSettings, type NotifierSettings } from './settings';
import { commentFolder, commentNote, pageTitle, slugify, uniqueSlug } from './writing';

/** How often the timer looks at whether a check is due. */
const TICK_MS = 5_000;
/** Longest wait between checks while the notifier keeps failing. */
const MAX_BACKOFF_MS = 30 * 60 * 1000;
/** How many pages of `approved` to read in one check. */
const MAX_APPROVED_PAGES = 20;

interface PluginData {
	settings: NotifierSettings;
	/** `next` from the last `approved` answer. */
	approvedNext: number;
	/**
	 * The notifier and key `approvedNext` belongs to. A different notifier, or a new key (a notifier
	 * set up again starts its feed over), starts again at 0; applying the feed again changes nothing.
	 */
	approvedFor: string;
	/** Approvals whose post has no note yet. */
	notWritten: NotWritten[];
}

export interface NotifierState {
	status: NotifierStatus | null;
	notices: NotifierNotice[];
	error: string | null;
	checking: boolean;
	checkedAt: number | null;
	nextCheckAt: number | null;
}

function isApprovedItem(value: unknown): value is ApprovedItem {
	if (typeof value !== 'object' || value === null) return false;
	const v = value as Record<string, unknown>;
	return (
		typeof v.seq === 'number' &&
		(v.action === 'add' || v.action === 'remove') &&
		typeof v.post === 'string' &&
		typeof v.comment === 'string'
	);
}

function readNotWritten(value: unknown): NotWritten[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter((entry): entry is { item: unknown; reason: unknown } => typeof entry === 'object' && entry !== null)
		.filter((entry) => isApprovedItem(entry.item))
		.map((entry) => ({
			item: entry.item as ApprovedItem,
			reason: typeof entry.reason === 'string' ? entry.reason : '',
		}));
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

class ConversationChild extends MarkdownRenderChild {
	constructor(
		containerEl: HTMLElement,
		private readonly host: ConversationHost,
		private readonly path: string,
		private readonly comments: string[],
	) {
		super(containerEl);
	}

	onload(): void {
		mountConversation(this.containerEl, this.host, this.path, this.comments);
	}
}

export default class NotifierPlugin extends Plugin {
	settings: NotifierSettings = { ...DEFAULT_SETTINGS };
	state: NotifierState = {
		status: null,
		notices: [],
		error: null,
		checking: false,
		checkedAt: null,
		nextCheckAt: null,
	};

	private data: PluginData = {
		settings: this.settings,
		approvedNext: 0,
		approvedFor: '',
		notWritten: [],
	};
	private failures = 0;
	private running: Promise<void> | null = null;
	private again = false;
	private statusBarEl: HTMLElement | null = null;
	private readonly editors = new Set<EditorView>();
	/** Each note's last seen `comments` list, to notice when it changes. */
	private readonly commentKeys = new Map<string, string>();
	private readonly store = new ConversationStore(fetchRemotePage);

	async onload(): Promise<void> {
		await this.loadPluginData();

		this.registerView(VIEW_TYPE_NOTICES, (leaf) => new NoticesView(leaf, this));
		this.addRibbonIcon('bell', 'Open notices', () => void this.openPanel());
		if (!Platform.isMobile) {
			this.statusBarEl = this.addStatusBarItem();
			this.statusBarEl.addClass('mod-clickable', 'notifier-status-bar');
			setTooltip(this.statusBarEl, 'Open notices');
			this.registerDomEvent(this.statusBarEl, 'click', () => void this.openPanel());
		}

		this.addCommand({ id: 'open', name: 'Open notices', callback: () => void this.openPanel() });
		this.addCommand({ id: 'check-now', name: 'Check for notices now', callback: () => void this.checkNow() });
		this.addCommand({
			id: 'new-comment',
			name: 'New comment on a page…',
			callback: () => new CommentModal(this.app, (address) => void this.writeComment(address)).open(),
		});
		this.addCommand({
			id: 'react',
			name: 'React to a page…',
			callback: () =>
				new ReactionModal(this.app, (address, emoji) => void this.writeComment(address, emoji)).open(),
		});
		this.addCommand({
			id: 'take-comments',
			name: 'Take comments on this note',
			checkCallback: (checking) => {
				const file = this.activeMarkdownFile();
				if (!file) return false;
				if (!checking) void this.addNotifierTo(file);
				return true;
			},
		});
		this.addCommand({
			id: 'send-notices',
			name: 'Send notices for this note',
			checkCallback: (checking) => {
				const file = this.activeMarkdownFile();
				if (!file) return false;
				if (!checking) void this.sendNoticesFor(file);
				return true;
			},
		});

		this.addSettingTab(new NotifierSettingTab(this.app, this));

		this.registerMarkdownPostProcessor((el, ctx) => this.addConversationToReadingView(el, ctx));
		this.registerEditorExtension(conversationExtension(this.editorHost()));
		this.registerEvent(this.app.metadataCache.on('changed', (file) => this.onMetadataChanged(file)));
		this.registerEvent(this.app.workspace.on('file-open', () => refreshEditors(this.editors)));

		this.app.workspace.onLayoutReady(() => {
			this.updateUi();
			void this.checkNow();
			this.registerInterval(window.setInterval(() => this.tick(), TICK_MS));
		});
	}

	// Plugin data

	private async loadPluginData(): Promise<void> {
		const raw = (await this.loadData()) as Record<string, unknown> | null;
		const saved = raw ?? {};
		this.settings = readSettings(saved['settings']);
		this.data = {
			settings: this.settings,
			approvedNext: typeof saved['approvedNext'] === 'number' ? saved['approvedNext'] : 0,
			approvedFor: typeof saved['approvedFor'] === 'string' ? saved['approvedFor'] : '',
			notWritten: readNotWritten(saved['notWritten']),
		};
	}

	private async savePluginData(): Promise<void> {
		this.data.settings = this.settings;
		await this.saveData(this.data);
	}

	/** Saves the settings; `connectionChanged` also checks again soon. */
	async saveSettings(connectionChanged: boolean): Promise<void> {
		await this.savePluginData();
		if (connectionChanged) {
			if (this.running) this.again = true;
			this.failures = 0;
			this.state.error = null;
			this.state.nextCheckAt = Date.now() + 2_000;
			if (!this.isConfigured()) {
				this.state.notices = [];
				this.state.status = null;
			}
			this.updateUi();
		}
	}

	notWritten(): NotWritten[] {
		return this.data.notWritten;
	}

	async forgetNotWritten(seq: number): Promise<void> {
		this.data.notWritten = this.data.notWritten.filter((entry) => entry.item.seq !== seq);
		await this.savePluginData();
		this.updateUi();
	}

	// Checking the notifier

	isConfigured(): boolean {
		return normalizeAddress(this.settings.notifierAddress) !== null && this.settings.key.trim() !== '';
	}

	private client(): NotifierClient {
		return new NotifierClient(this.settings.notifierAddress, this.settings.key);
	}

	async testConnection(): Promise<NotifierStatus> {
		return this.client().status();
	}

	private tick(): void {
		if (!this.isConfigured() || this.running) return;
		if (this.state.nextCheckAt !== null && Date.now() < this.state.nextCheckAt) return;
		void this.checkNow();
	}

	/** Checks the notifier now. While a check is running, another one follows it. */
	checkNow(): Promise<void> {
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = (async () => {
			do {
				this.again = false;
				await this.check();
			} while (this.again);
		})().finally(() => {
			this.running = null;
		});
		return this.running;
	}

	private async check(): Promise<void> {
		if (!this.isConfigured()) {
			this.state.notices = [];
			this.state.error = null;
			this.updateUi();
			return;
		}
		this.state.checking = true;
		this.updateUi();
		const interval = this.settings.intervalMinutes * 60_000;
		try {
			const client = this.client();
			const status = await client.status();
			this.state.status = status;
			if (!this.settings.siteAddress.trim() && normalizeAddress(status.site)) {
				this.settings.siteAddress = status.site;
				await this.savePluginData();
			}
			this.state.notices = await client.notices();
			if (status.writes === 'obsidian') await this.writeApproved(client);
			this.state.error = null;
			this.failures = 0;
			this.state.nextCheckAt = Date.now() + interval;
		} catch (error) {
			this.failures++;
			this.state.error = message(error);
			const wait = Math.min(interval * 2 ** Math.min(this.failures, 10), MAX_BACKOFF_MS);
			this.state.nextCheckAt = Date.now() + Math.max(wait, interval);
		} finally {
			this.state.checking = false;
			this.state.checkedAt = Date.now();
			this.updateUi();
		}
	}

	/** Reads `approved` and writes the changes into the posts' notes. */
	private async writeApproved(client: NotifierClient): Promise<void> {
		const feed = `${normalizeAddress(this.settings.notifierAddress) ?? ''} ${keyMark(this.settings.key)}`;
		if (this.data.approvedFor !== feed) {
			this.data.approvedFor = feed;
			this.data.approvedNext = 0;
			this.data.notWritten = [];
		}
		let since = this.data.approvedNext;
		const items: ApprovedItem[] = [];
		for (let i = 0; i < MAX_APPROVED_PAGES; i++) {
			const page = await client.approved(since);
			items.push(...page.items);
			const advanced = page.next > since;
			since = Math.max(since, page.next);
			if (page.items.length === 0 || !advanced) break;
		}
		const result = await applyApproved([...this.data.notWritten.map((entry) => entry.item), ...items], this.postNotes());
		this.data.approvedNext = since;
		this.data.notWritten = result.notWritten;
		await this.savePluginData();
		if (result.changed.length > 0) this.store.clear();
	}

	private postNotes(): PostNotes {
		return {
			find: (post) => this.notePathFor(post),
			comments: (path) => this.commentsFor(path),
			update: async (path, fn) => {
				const file = this.app.vault.getFileByPath(path);
				if (!file) throw new Error('The note is gone.');
				await this.app.fileManager.processFrontMatter(file, fn);
			},
		};
	}

	async decide(notice: NotifierNotice, decision: Decision): Promise<void> {
		try {
			await this.client().decide(notice.id, decision);
		} catch (error) {
			if (!(error instanceof NotifierError && error.status === 404)) {
				new Notice(`Notifier: ${message(error)}`);
				return;
			}
			new Notice('Notifier: this notice was already decided.');
		}
		this.state.notices = this.state.notices.filter((n) => n.id !== notice.id);
		this.updateUi();
		void this.checkNow();
	}

	// Notes and addresses

	/** The vault path of the note published at `address`, or null. */
	notePathFor(address: string): string | null {
		for (const path of addressToNotePaths(address, this.settings.siteAddress, this.settings.siteFolder)) {
			const file = this.app.vault.getFileByPath(normalizePath(path));
			if (file && file.extension === 'md') return file.path;
		}
		return null;
	}

	/** A note's `comments` list, from the metadata cache. */
	commentsFor(path: string): string[] {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return [];
		return commentsList(this.app.metadataCache.getFileCache(file)?.frontmatter?.['comments']);
	}

	private conversationHost(): ConversationHost {
		return {
			store: this.store,
			postAddresses: (path) => noteToAddresses(path, this.settings.siteAddress, this.settings.siteFolder),
			commentsFor: (path) => this.commentsFor(path),
		};
	}

	/** When a note's `comments` list changes, shows the new conversation wherever the note is open. */
	private onMetadataChanged(file: TFile): void {
		const key = this.commentsFor(file.path).join('\n');
		if ((this.commentKeys.get(file.path) ?? '') === key) return;
		if (key) this.commentKeys.set(file.path, key);
		else this.commentKeys.delete(file.path);
		refreshEditors(this.editors, file.path);
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view;
			if (view instanceof MarkdownView && view.file?.path === file.path && view.getMode() === 'preview') {
				view.previewMode.rerender(true);
			}
		}
	}

	private editorHost(): EditorHost {
		const host = this.conversationHost();
		return {
			editors: this.editors,
			commentsFor: (path) => this.commentsFor(path),
			mount: (el, path, comments) => mountConversation(el, host, path, comments),
		};
	}

	private addConversationToReadingView(el: HTMLElement, ctx: MarkdownPostProcessorContext): void {
		const comments = this.commentsFor(ctx.sourcePath);
		if (comments.length === 0) return;
		const info = ctx.getSectionInfo(el);
		if (!info) return;
		const lines = info.text.split('\n');
		let last = lines.length - 1;
		while (last > 0 && (lines[last] ?? '').trim() === '') last--;
		if (info.lineEnd < last) return;
		const box = el.createDiv();
		ctx.addChild(new ConversationChild(box, this.conversationHost(), ctx.sourcePath, comments));
	}

	private activeMarkdownFile(): TFile | null {
		const file = this.app.workspace.getActiveFile();
		return file && file.extension === 'md' ? file : null;
	}

	// Writing

	private async ensureFolder(path: string): Promise<void> {
		let current = '';
		for (const part of path.split('/')) {
			current = current ? `${current}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (existing instanceof TFolder) continue;
			if (existing) throw new Error(`${current} is a file, not a folder.`);
			await this.app.vault.createFolder(current);
		}
	}

	/** Writes a comment (or, with `reaction`, a reaction) to the page at `address`. */
	async writeComment(address: string, reaction?: string): Promise<void> {
		const notifier = normalizeAddress(this.settings.notifierAddress);
		if (!notifier) {
			new Notice('Notifier: set the notifier address in the settings first.');
			return;
		}
		let title = address;
		try {
			const page = await fetchRemotePage(address);
			if (page.status >= 200 && page.status < 300) title = pageTitle(page.text, address, page.contentType);
			else new Notice(`Notifier: the page answered ${page.status}. Using its address as the title.`);
		} catch {
			new Notice("Notifier: couldn't read the page. Using its address as the title.");
		}

		const date = new Date();
		const folder = normalizePath(commentFolder(this.settings.siteFolder, this.settings.commentsFolder, date));
		const prefix = reaction ? 'react' : 're';
		try {
			await this.ensureFolder(folder);
			const slug = uniqueSlug(slugify(title), (candidate) =>
				this.app.vault.getAbstractFileByPath(normalizePath(`${folder}/${prefix}-${candidate}.md`)) !== null,
			);
			const content = commentNote({
				title,
				address,
				author: this.settings.authorName,
				notifier: this.settings.notifierAddress.trim(),
				date,
				reaction,
			});
			const file = await this.app.vault.create(normalizePath(`${folder}/${prefix}-${slug}.md`), content);
			const leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file, { active: true, state: { mode: 'source' } });
			if (leaf.view instanceof MarkdownView) {
				const editor = leaf.view.editor;
				const line = editor.lastLine();
				editor.setCursor({ line, ch: editor.getLine(line).length });
				editor.focus();
			}
		} catch (error) {
			new Notice(`Notifier: couldn't write the note. ${message(error)}`);
		}
	}

	private async addNotifierTo(file: TFile): Promise<void> {
		const notifier = this.settings.notifierAddress.trim();
		if (!normalizeAddress(notifier)) {
			new Notice('Notifier: set the notifier address in the settings first.');
			return;
		}
		try {
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				frontmatter['notifier'] = notifier;
			});
			new Notice('Notifier added to this note.');
		} catch (error) {
			new Notice(`Notifier: couldn't edit the note. ${message(error)}`);
		}
	}

	private async sendNoticesFor(file: TFile): Promise<void> {
		if (!this.isConfigured()) {
			new Notice('Notifier: set the notifier address and key in the settings first.');
			return;
		}
		const page = noteToAddress(file.path, this.settings.siteAddress, this.settings.siteFolder);
		if (!page) {
			new Notice("Notifier: this note isn't in the pages folder, or the site address isn't set.");
			return;
		}
		try {
			await this.client().send(page);
			new Notice('Notifier: sending notices for this note.');
		} catch (error) {
			new Notice(`Notifier: ${message(error)}`);
		}
	}

	// Panel and status bar

	async openPanel(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_NOTICES)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE_NOTICES, active: true });
		}
		await workspace.revealLeaf(leaf);
	}

	private updateUi(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_NOTICES)) {
			if (leaf.view instanceof NoticesView) leaf.view.render();
		}
		const bar = this.statusBarEl;
		if (!bar) return;
		bar.empty();
		if (!this.isConfigured()) {
			bar.hide();
			return;
		}
		bar.show();
		setIcon(bar.createSpan({ cls: 'notifier-status-icon' }), 'bell');
		const count = this.state.notices.length;
		const text = this.state.error ? "can't connect" : `${count} waiting`;
		bar.createSpan({ text: ` ${text}` });
	}
}

/** A short mark that changes when the key does, so the key itself isn't stored twice. */
function keyMark(key: string): string {
	let hash = 0x811c9dc5;
	for (const char of key.trim()) {
		hash ^= char.codePointAt(0) ?? 0;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16);
}
