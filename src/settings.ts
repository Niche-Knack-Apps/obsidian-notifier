/**
 * Settings: where the notifier is, the key, and where the site's pages live.
 */

import { App, PluginSettingTab, Setting } from 'obsidian';
import type { SettingDefinitionItem, TextComponent } from 'obsidian';
import { normalizeAddress, normalizeFolder } from './addresses';
import type { NotifierStatus } from './api';
import type NotifierPlugin from './main';

export interface NotifierSettings {
	/** For example `https://ann.example/notifier`. */
	notifierAddress: string;
	/** Sent as `Authorization: Bearer <key>`. */
	key: string;
	/** `author` in new comments. */
	authorName: string;
	/** For example `https://ann.example/`. */
	siteAddress: string;
	/** The vault folder that holds the site's pages, for example `site`. */
	siteFolder: string;
	/** The folder for new comments, inside the site folder. */
	commentsFolder: string;
	/** Minutes between checks. */
	intervalMinutes: number;
}

export const DEFAULT_SETTINGS: NotifierSettings = {
	notifierAddress: '',
	key: '',
	authorName: '',
	siteAddress: '',
	siteFolder: '',
	commentsFolder: 'comments',
	intervalMinutes: 1,
};

export const INTERVALS = [1, 2, 5, 10, 15, 30, 60] as const;

/** Settings from plugin data, with anything missing or of the wrong type set to its default. */
export function readSettings(value: unknown): NotifierSettings {
	const data = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
	const text = (key: keyof NotifierSettings): string => {
		const v = data[key];
		return typeof v === 'string' ? v : (DEFAULT_SETTINGS[key] as string);
	};
	const interval = data['intervalMinutes'];
	return {
		notifierAddress: text('notifierAddress'),
		key: text('key'),
		authorName: text('authorName'),
		siteAddress: text('siteAddress'),
		siteFolder: text('siteFolder'),
		commentsFolder: text('commentsFolder'),
		intervalMinutes:
			typeof interval === 'number' && Number.isFinite(interval) && interval >= 1
				? Math.min(Math.round(interval), 24 * 60)
				: DEFAULT_SETTINGS.intervalMinutes,
	};
}

export function describeWrites(writes: NotifierStatus['writes']): string {
	return writes === 'obsidian' ? 'this plugin, into your notes' : 'the notifier, on the server';
}

/** One row of the settings tab: what it is called, and what it adds to the row. */
interface Row {
	name: string;
	desc: string;
	build: (setting: Setting) => void;
}

interface Section {
	heading: string;
	rows: Row[];
}

export class NotifierSettingTab extends PluginSettingTab {
	private testResult = '';
	/** The site address field as last drawn, so Test connection can fill it in. */
	private siteText: TextComponent | null = null;

	constructor(
		app: App,
		private readonly plugin: NotifierPlugin,
	) {
		super(app, plugin);
	}

	/** Obsidian 1.13 and later draws these rows itself and finds them in settings search. */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.sections().map((section) => ({
			type: 'group' as const,
			heading: section.heading,
			items: section.rows.map((row) => ({
				name: row.name,
				desc: row.desc,
				render: (setting: Setting) => row.build(setting),
			})),
		}));
	}

	/** The same rows for Obsidian before 1.13. */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		for (const section of this.sections()) {
			new Setting(containerEl).setName(section.heading).setHeading();
			for (const row of section.rows) {
				row.build(new Setting(containerEl).setName(row.name).setDesc(row.desc));
			}
		}
	}

	private sections(): Section[] {
		const settings = this.plugin.settings;
		return [
			{
				heading: 'Connection',
				rows: [
					{
						name: 'Notifier address',
						desc: 'Where your notifier runs. Use https so the key stays private.',
						build: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder('https://ann.example/notifier')
									.setValue(settings.notifierAddress)
									.onChange(async (value) => {
										settings.notifierAddress = value.trim();
										await this.plugin.saveSettings(true);
									}),
							);
						},
					},
					{
						name: 'Key',
						desc: 'The key shown in the notifier settings.',
						build: (setting) => {
							setting.addText((text) => {
								text.inputEl.type = 'password';
								text.inputEl.autocomplete = 'off';
								text.setValue(settings.key).onChange(async (value) => {
									settings.key = value.trim();
									await this.plugin.saveSettings(true);
								});
							});
						},
					},
					{
						name: 'Test connection',
						desc: this.testResult || 'Check the address and the key.',
						build: (setting) => {
							setting.addButton((button) =>
								button.setButtonText('Test connection').onClick(async () => {
									button.setDisabled(true);
									setting.setDesc('Connecting…');
									try {
										const status = await this.plugin.testConnection();
										this.testResult = [
											`Connected. Site: ${status.site || 'not set'}.`,
											`Approvals are written by ${describeWrites(status.writes)}.`,
											`Waiting: ${status.pending}.`,
										].join(' ');
										if (!settings.siteAddress.trim() && normalizeAddress(status.site)) {
											settings.siteAddress = status.site;
											this.siteText?.setValue(status.site);
											await this.plugin.saveSettings(false);
										}
									} catch (error) {
										this.testResult = error instanceof Error ? error.message : String(error);
									}
									button.setDisabled(false);
									setting.setDesc(this.testResult);
								}),
							);
						},
					},
				],
			},
			{
				heading: 'Your site',
				rows: [
					{
						name: 'Your name',
						desc: 'The author of your comments.',
						build: (setting) => {
							setting.addText((text) =>
								text.setValue(settings.authorName).onChange(async (value) => {
									settings.authorName = value;
									await this.plugin.saveSettings(false);
								}),
							);
						},
					},
					{
						name: 'Site address',
						desc: 'The address of your site. Test connection fills it in when it is empty.',
						build: (setting) => {
							setting.addText((text) => {
								this.siteText = text;
								text
									.setPlaceholder('https://ann.example/')
									.setValue(settings.siteAddress)
									.onChange(async (value) => {
										settings.siteAddress = value.trim();
										await this.plugin.saveSettings(false);
									});
							});
						},
					},
					{
						name: 'Pages folder',
						desc: "The vault folder that holds your site's pages, for example site.",
						build: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder('site')
									.setValue(settings.siteFolder)
									.onChange(async (value) => {
										settings.siteFolder = normalizeFolder(value);
										await this.plugin.saveSettings(false);
									}),
							);
						},
					},
					{
						name: 'Comments folder',
						desc: 'Where new comments go, inside the pages folder. Each goes in a YYYY/MM/DD folder.',
						build: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder('comments')
									.setValue(settings.commentsFolder)
									.onChange(async (value) => {
										settings.commentsFolder = normalizeFolder(value);
										await this.plugin.saveSettings(false);
									}),
							);
						},
					},
				],
			},
			{
				heading: 'Checking',
				rows: [
					{
						name: 'Check every',
						desc: 'How often to look for new notices.',
						build: (setting) => {
							setting.addDropdown((dropdown) => {
								for (const minutes of INTERVALS) {
									dropdown.addOption(String(minutes), minutes === 1 ? '1 minute' : `${minutes} minutes`);
								}
								if (!INTERVALS.some((m) => m === settings.intervalMinutes)) {
									dropdown.addOption(String(settings.intervalMinutes), `${settings.intervalMinutes} minutes`);
								}
								dropdown.setValue(String(settings.intervalMinutes)).onChange(async (value) => {
									settings.intervalMinutes = Number(value);
									await this.plugin.saveSettings(true);
								});
							});
						},
					},
				],
			},
		];
	}
}
