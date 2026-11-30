import joplin from 'api';
import { MenuItemLocation, SettingItemType, ToastType } from 'api/types';
import {
	DEFAULT_SETTINGS,
	appendCostPerRound,
	costPerRoundLine,
	isoDate,
	normalizeCalibersInText,
	rangeLogRowFromText,
	rangeLogTable,
	type Settings,
} from './core';

const SECTION = 'gunsnprices';
const KEY_CURRENCY = 'gunsnprices.currency';
const KEY_LINK_CALIBERS = 'gunsnprices.linkCalibers';

const CMD_NORMALIZE = 'gunsnprices.normalizeCaliber';
const CMD_COST_PER_ROUND = 'gunsnprices.insertCostPerRound';
const CMD_RANGE_LOG = 'gunsnprices.rangeLogTable';

async function settings(): Promise<Settings> {
	const v = await joplin.settings.values([KEY_CURRENCY, KEY_LINK_CALIBERS]);
	const currency = typeof v[KEY_CURRENCY] === 'string' && v[KEY_CURRENCY].trim() ? v[KEY_CURRENCY] : DEFAULT_SETTINGS.currency;
	return { currency, linkCalibers: Boolean(v[KEY_LINK_CALIBERS]) };
}

async function toast(message: string, type: ToastType = ToastType.Info): Promise<void> {
	try {
		await joplin.views.dialogs.showToast({ message, type, duration: 4000 });
	} catch {
		// toasts need Joplin 3.1+; older versions just do without the confirmation
	}
}

async function selectedText(): Promise<string> {
	const text = await joplin.commands.execute('selectedText');
	return typeof text === 'string' ? text : '';
}

function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let costPerRoundDialog: string | null = null;

/** Ask for price, rounds and an optional ammo title. Returns null when cancelled. */
async function askCostPerRound(currency: string): Promise<{ price: number; rounds: number; title: string } | null> {
	if (!costPerRoundDialog) {
		costPerRoundDialog = await joplin.views.dialogs.create('gunsnprices-cost-per-round');
		await joplin.views.dialogs.setFitToContent(costPerRoundDialog, true);
		await joplin.views.dialogs.setButtons(costPerRoundDialog, [
			{ id: 'ok', title: 'Insert' },
			{ id: 'cancel', title: 'Cancel' },
		]);
	}
	await joplin.views.dialogs.setHtml(
		costPerRoundDialog,
		`
		<form name="cpr" style="min-width: 320px; font-family: inherit;">
			<h3 style="margin-top: 0;">Cost per round</h3>
			<p>Select an ammo line with a price (for example <code>Federal 9mm 115gr FMJ 50rd $18.99</code>) to skip this dialog.</p>
			<p><label>Price of the box (${escapeHtml(currency)})<br>
				<input type="number" name="price" step="0.01" min="0" placeholder="18.99" autofocus style="width: 100%;"></label></p>
			<p><label>Rounds in the box<br>
				<input type="number" name="rounds" step="1" min="1" placeholder="50" style="width: 100%;"></label></p>
			<p><label>Ammo (optional)<br>
				<input type="text" name="title" placeholder="Federal 9mm 115gr FMJ 50rd" style="width: 100%;"></label></p>
		</form>`,
	);
	const result = await joplin.views.dialogs.open(costPerRoundDialog);
	if (result.id !== 'ok') return null;
	const form = (result.formData && result.formData.cpr) || {};
	const price = parseFloat(String(form.price ?? '').replace(/,/g, ''));
	const rounds = parseInt(String(form.rounds ?? ''), 10);
	return { price, rounds, title: String(form.title ?? '') };
}

joplin.plugins.register({
	onStart: async function () {
		await joplin.settings.registerSection(SECTION, {
			label: 'GunsNPrices',
			iconName: 'fas fa-crosshairs',
			description: 'Caliber names, cost per round and range log tables. Everything runs on this device; nothing is sent anywhere.',
		});
		await joplin.settings.registerSettings({
			[KEY_CURRENCY]: {
				value: DEFAULT_SETTINGS.currency,
				type: SettingItemType.String,
				section: SECTION,
				public: true,
				label: 'Currency symbol',
				description: 'Shown before prices and cost per round. Prices in notes are read with this symbol or with $.',
			},
			[KEY_LINK_CALIBERS]: {
				value: DEFAULT_SETTINGS.linkCalibers,
				type: SettingItemType.Bool,
				section: SECTION,
				public: true,
				label: 'Link calibers in range log tables',
				description: "The caliber cell becomes a link to that caliber's price comparison page on gunsnprices.com.",
			},
		});

		await joplin.commands.register({
			name: CMD_NORMALIZE,
			label: 'Normalize caliber in selection',
			iconName: 'fas fa-crosshairs',
			enabledCondition: 'oneNoteSelected',
			execute: async () => {
				const selection = await selectedText();
				if (!selection.trim()) {
					await toast('Select a caliber first, for example 9mm Luger.');
					return;
				}
				const result = normalizeCalibersInText(selection);
				if (!result.changed) {
					await toast('No caliber to normalize in the selection.');
					return;
				}
				await joplin.commands.execute('replaceSelection', result.text);
				await toast(`Normalized ${result.changed} caliber${result.changed === 1 ? '' : 's'}.`, ToastType.Success);
			},
		});

		await joplin.commands.register({
			name: CMD_COST_PER_ROUND,
			label: 'Insert cost per round',
			iconName: 'fas fa-calculator',
			enabledCondition: 'oneNoteSelected',
			execute: async () => {
				const s = await settings();
				const selection = await selectedText();
				if (selection.trim()) {
					const result = appendCostPerRound(selection, s.currency);
					if (result.changed) {
						await joplin.commands.execute('replaceSelection', result.text);
						const note = result.missingRounds ? ` ${result.missingRounds} line(s) had no round count.` : '';
						await toast(`Added cost per round to ${result.changed} line${result.changed === 1 ? '' : 's'}.${note}`, ToastType.Success);
						return;
					}
					if (result.missingRounds) {
						await toast('Found a price but no round count. Add "50rd" or "1000 Rounds" to the line, or use the dialog.');
					}
				}
				const input = await askCostPerRound(s.currency);
				if (!input) return;
				const line = costPerRoundLine(input, s.currency);
				if (!line) {
					await toast('Enter a price above zero and at least one round.', ToastType.Error);
					return;
				}
				await joplin.commands.execute(selection ? 'replaceSelection' : 'insertText', line);
			},
		});

		await joplin.commands.register({
			name: CMD_RANGE_LOG,
			label: 'Range log table',
			iconName: 'fas fa-table',
			enabledCondition: 'oneNoteSelected',
			execute: async () => {
				const s = await settings();
				const selection = await selectedText();
				const row = rangeLogRowFromText(selection, isoDate(), s);
				const table = rangeLogTable(row);
				if (selection) {
					await joplin.commands.execute('replaceSelection', table);
				} else {
					await joplin.commands.execute('insertText', table);
				}
			},
		});

		await joplin.views.menus.create(
			'gunsnprices.menu',
			'GunsNPrices',
			[{ commandName: CMD_NORMALIZE }, { commandName: CMD_COST_PER_ROUND }, { commandName: CMD_RANGE_LOG }],
			MenuItemLocation.Tools,
		);
		await joplin.views.menuItems.create('gunsnprices.context.normalize', CMD_NORMALIZE, MenuItemLocation.EditorContextMenu);
		await joplin.views.menuItems.create('gunsnprices.context.costPerRound', CMD_COST_PER_ROUND, MenuItemLocation.EditorContextMenu);
	},
});
