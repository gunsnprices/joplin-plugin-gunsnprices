// Pure logic behind the commands: normalizing calibers, reading ammo lines, cost per round, range log tables.
// No Joplin imports here, so everything can be unit tested in Node.
import { findCalibers, listCalibers, normalizeCaliber, parseTitle, roundsPerBox, costPerRound } from 'gunsnprices';
import type { Caliber } from 'gunsnprices';

export interface Settings {
	/** Currency symbol or code shown before prices; prices in notes are also read with it. */
	currency: string;
	/** Turn caliber cells in range log tables into links to their GunsNPrices price comparison page. */
	linkCalibers: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
	currency: '$',
	linkCalibers: false,
};

// ---------------------------------------------------------------- formatting

function symbolPrefix(currency: string): string {
	const c = currency.trim() || '$';
	return /^[A-Za-z]{2,}$/.test(c) ? c + ' ' : c;
}

/** "$1,234.50" */
export function formatMoney(value: number, currency = '$'): string {
	const n = value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	return symbolPrefix(currency) + n;
}

/** Cost per round: "$0.38", or three decimals below ten cents ("$0.066"). */
export function formatPerRound(value: number, currency = '$'): string {
	const digits = value < 0.1 ? 3 : 2;
	return symbolPrefix(currency) + value.toFixed(digits);
}

/** "1,000" */
export function formatCount(value: number): string {
	return value.toLocaleString('en-US');
}

// ---------------------------------------------------------------- prices in text

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function symbols(currency: string): string {
	const list = ['US$', '$', 'USD', currency.trim()].filter((s, i, a) => s.length > 0 && a.indexOf(s) === i);
	list.sort((a, b) => b.length - a.length);
	return list.map(escapeRegExp).join('|');
}

function amount(s: string): number {
	return parseFloat(s.replace(/,/g, ''));
}

/** Remove separators left behind after a price was taken out of a line. */
export function tidy(s: string): string {
	return s
		.replace(/\s+[@|–—-](?=\s|$)/g, ' ')
		.replace(/^[\s@|,;:–—-]+/, '')
		.replace(/[\s@|,;:–—-]+$/, '')
		.replace(/\s{2,}/g, ' ')
		.trim();
}

export interface PriceMatch {
	price: number;
	/** the text with the price taken out */
	rest: string;
}

/** A price written with a currency symbol inside free text: "$18.99", "18.99 USD", "€17.50" (with currency "€"). */
export function extractPrice(text: string, currency = '$'): PriceMatch | null {
	const sym = symbols(currency);
	const re = new RegExp(String.raw`(^|[\s(:,;|])(?:(?:${sym})\s?${NUM}|${NUM}\s?(?:${sym}))(?=$|[\s),;|])`, 'i');
	const m = re.exec(text);
	if (!m) return null;
	const value = amount(m[2] ?? m[3] ?? '');
	if (!(value > 0)) return null;
	const rest = text.slice(0, m.index) + (m[1] ?? '') + text.slice(m.index + m[0].length);
	return { price: value, rest: tidy(rest) };
}

// ---------------------------------------------------------------- cost per round

export interface AmmoLine {
	/** the line without the price */
	title: string;
	price: number;
	rounds: number | null;
	caliber: Caliber | null;
	costPerRound: number | null;
}

/** Read an ammo line such as "Federal 9mm 115gr FMJ 50rd $18.99". Returns null when there is no price. */
export function readAmmoLine(line: string, currency = '$'): AmmoLine | null {
	const p = extractPrice(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''), currency);
	if (!p) return null;
	const rounds = roundsPerBox(p.rest);
	return {
		title: p.rest,
		price: p.price,
		rounds,
		caliber: findCalibers(p.rest)[0] ?? null,
		costPerRound: costPerRound(p.price, rounds),
	};
}

/** "$0.38/rd" */
export function perRoundTag(value: number, currency = '$'): string {
	return formatPerRound(value, currency) + '/rd';
}

export interface CostPerRoundInput {
	price: number;
	rounds: number;
	title?: string;
}

/**
 * The line the "Insert cost per round" command writes:
 * "Federal 9mm 115gr FMJ 50rd — $18.99 — $0.38/rd", or without a title "$18.99 / 50 rounds = $0.38/rd".
 */
export function costPerRoundLine(input: CostPerRoundInput, currency = '$'): string | null {
	const cpr = costPerRound(input.price, input.rounds);
	if (cpr == null) return null;
	const title = (input.title ?? '').trim();
	if (title) return `${title} — ${formatMoney(input.price, currency)} — ${perRoundTag(cpr, currency)}`;
	return `${formatMoney(input.price, currency)} / ${formatCount(input.rounds)} rounds = ${perRoundTag(cpr, currency)}`;
}

export interface AppendResult {
	text: string;
	/** number of lines that got a cost per round */
	changed: number;
	/** lines with a price but no round count */
	missingRounds: number;
}

const ALREADY_TAGGED = /\/rd\s*$/i;

/**
 * Append " — $0.38/rd" to every selected line that has a price and a round count.
 * Lines already ending in "/rd" and lines without a price are left alone.
 */
export function appendCostPerRound(selection: string, currency = '$'): AppendResult {
	let changed = 0;
	let missingRounds = 0;
	const text = selection
		.split(/(\r?\n)/)
		.map((chunk) => {
			if (/^\r?\n$/.test(chunk) || !chunk.trim() || ALREADY_TAGGED.test(chunk)) return chunk;
			const line = readAmmoLine(chunk, currency);
			if (!line) return chunk;
			if (line.costPerRound == null) {
				missingRounds++;
				return chunk;
			}
			changed++;
			return chunk.replace(/\s+$/, '') + ' — ' + perRoundTag(line.costPerRound, currency);
		})
		.join('');
	return { text, changed, missingRounds };
}

// ---------------------------------------------------------------- range log table

export interface RangeLogRow {
	date: string;
	firearm: string;
	caliber: string;
	ammo: string;
	rounds: string;
	distance: string;
	notes: string;
}

export const RANGE_LOG_COLUMNS: { key: keyof RangeLogRow; label: string }[] = [
	{ key: 'date', label: 'Date' },
	{ key: 'firearm', label: 'Firearm' },
	{ key: 'caliber', label: 'Caliber' },
	{ key: 'ammo', label: 'Ammo' },
	{ key: 'rounds', label: 'Rounds' },
	{ key: 'distance', label: 'Distance' },
	{ key: 'notes', label: 'Notes' },
];

/** Today as YYYY-MM-DD in local time. */
export function isoDate(d: Date = new Date()): string {
	const p = (n: number): string => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function caliberCell(c: Caliber | null, link: boolean): string {
	if (!c) return '';
	return link && c.url ? `[${c.name}](${c.url})` : c.name;
}

/**
 * Pre-fill a range log row from the selected text: a firearm title fills Firearm and Caliber, an ammo title fills
 * Ammo, Caliber and Rounds, a bare caliber fills Caliber. Anything else is left empty.
 */
export function rangeLogRowFromText(text: string, date: string, settings: Settings): RangeLogRow {
	const row: RangeLogRow = { date, firearm: '', caliber: '', ammo: '', rounds: '', distance: '', notes: '' };
	const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? '';
	if (!line) return row;
	const priced = extractPrice(line, settings.currency);
	const title = priced ? priced.rest : line;
	const only = normalizeCaliber(title);
	if (only && findCalibers(title).length === 1 && !/\d+\s*(?:rd|rds|rounds?|gr|grain)\b/i.test(title) && title.split(/\s+/).length <= 4) {
		row.caliber = caliberCell(only, settings.linkCalibers);
		return row;
	}
	const info = parseTitle(title);
	row.caliber = caliberCell(info.caliber, settings.linkCalibers);
	if (info.kind === 'ammo') {
		row.ammo = title;
		if (info.rounds) row.rounds = String(info.rounds);
	} else {
		row.firearm = info.model ? info.model.model : title;
	}
	return row;
}

function cell(s: string): string {
	return s.replace(/\|/g, '\\|').trim();
}

/** A Markdown table with the range log columns and one row. */
export function rangeLogTable(row: RangeLogRow): string {
	const header = `| ${RANGE_LOG_COLUMNS.map((c) => c.label).join(' | ')} |`;
	const rule = `|${RANGE_LOG_COLUMNS.map(() => '---').join('|')}|`;
	const body = `| ${RANGE_LOG_COLUMNS.map((c) => cell(row[c.key])).join(' | ')} |`;
	return `${header}\n${rule}\n${body}\n`;
}

// ---------------------------------------------------------------- caliber normalization

// Words that appear in caliber spellings but not in the canonical names ("9mm Luger", "300 BLK", "S&W").
const EXTRA_WORDS =
	'win winchester rem remington mag magnum wby weatherby spl special sprg springfield spfd government govt gov ' +
	'acp auto s&w sw s w smith wesson and & blackout blk black out creedmoor creed cm crd creedmore parabellum ' +
	'para luger gauge ga gauges bore lr long rifle h&h holland h&r h r bm bushmaster bush nato aac mm cal caliber ' +
	'x short super express';

let vocabulary: Set<string> | null = null;

function words(s: string): string[] {
	return s
		.toLowerCase()
		.replace(/×/g, 'x')
		.split(/[\s\-_/]+/)
		.map((t) => t.replace(/^[("'[]+/, '').replace(/[)"'\],.]+$/, ''))
		.filter((t) => t.length > 0);
}

function vocab(): Set<string> {
	if (vocabulary) return vocabulary;
	const v = new Set(EXTRA_WORDS.split(' '));
	for (const c of listCalibers()) {
		for (const w of words(c.name)) if (!/\d/.test(w)) v.add(w);
	}
	vocabulary = v;
	return v;
}

const NUMBER_WORD = /^\.?\d+(?:[.,]\d+)?(?:x\.?\d+(?:[.,]\d+)?)?([a-z&]*)$/;

/** True when the text is a caliber and nothing else: "9mm Luger" yes, "9mm 115gr FMJ" or "9mm +P" no. */
export function isCaliberOnly(text: string): boolean {
	const toks = words(text);
	if (!toks.length || !toks.some((t) => /\d/.test(t))) return false;
	const v = vocab();
	const ok = toks.every((t) => {
		if (v.has(t)) return true;
		const m = NUMBER_WORD.exec(t);
		return m !== null && (m[1] === '' || v.has(m[1] ?? ''));
	});
	return ok && findCalibers(text).length <= 1 && normalizeCaliber(text) !== null;
}

const WRAPPERS: [string, string][] = [
	['[[', ']]'],
	['**', '**'],
	['==', '=='],
	['`', '`'],
	['*', '*'],
	['_', '_'],
	['"', '"'],
	["'", "'"],
	['(', ')'],
];

function normalizeSegment(seg: string): { text: string; changed: boolean } {
	// keep list markers, "key: " prefixes, surrounding spaces and matching wrappers such as **...** or (...)
	const m = /^(\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:[A-Za-z][\w -]*:\s+)?)([\s\S]*?)(\s*)$/.exec(seg);
	if (!m) return { text: seg, changed: false };
	let head = m[1] ?? '';
	let core = m[2] ?? '';
	let tail = m[3] ?? '';
	for (let again = true; again; ) {
		again = false;
		for (const [open, close] of WRAPPERS) {
			if (core.length > open.length + close.length && core.startsWith(open) && core.endsWith(close)) {
				head += open;
				tail = close + tail;
				core = core.slice(open.length, core.length - close.length);
				again = true;
				break;
			}
		}
	}
	if (!isCaliberOnly(core)) return { text: seg, changed: false };
	const c = normalizeCaliber(core);
	if (!c || c.name === core.trim()) return { text: seg, changed: false };
	return { text: head + c.name + tail, changed: true };
}

export interface NormalizeResult {
	text: string;
	/** number of calibers rewritten */
	changed: number;
}

/**
 * Rewrite calibers in a selection to their canonical names ("9mm Luger" -> "9×19mm Parabellum").
 * Works per line and per table cell or comma-separated item; anything that is not only a caliber is left alone.
 */
export function normalizeCalibersInText(text: string): NormalizeResult {
	let changed = 0;
	const out = text
		.split(/(\r?\n)/)
		.map((chunk) => {
			if (/^\r?\n$/.test(chunk)) return chunk;
			return chunk
				.split(/([|,;])/)
				.map((seg) => {
					if (/^[|,;]$/.test(seg)) return seg;
					const r = normalizeSegment(seg);
					if (r.changed) changed++;
					return r.text;
				})
				.join('');
		})
		.join('');
	return { text: out, changed };
}
