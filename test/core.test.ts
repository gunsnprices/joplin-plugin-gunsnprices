import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	DEFAULT_SETTINGS,
	appendCostPerRound,
	costPerRoundLine,
	extractPrice,
	formatMoney,
	formatPerRound,
	isCaliberOnly,
	isoDate,
	normalizeCalibersInText,
	rangeLogRowFromText,
	rangeLogTable,
	readAmmoLine,
} from '../src/core';

describe('formatting', () => {
	it('formats money and cost per round', () => {
		assert.equal(formatMoney(1234.5, '$'), '$1,234.50');
		assert.equal(formatMoney(18.99, 'EUR'), 'EUR 18.99');
		assert.equal(formatPerRound(0.3798, '$'), '$0.38');
		assert.equal(formatPerRound(0.0659, '$'), '$0.066');
	});

	it('writes ISO dates', () => {
		assert.equal(isoDate(new Date(2026, 10, 30)), '2026-11-30');
		assert.match(isoDate(), /^\d{4}-\d{2}-\d{2}$/);
	});
});

describe('prices in text', () => {
	it('finds prices written with a currency symbol', () => {
		assert.deepEqual(extractPrice('Federal 9mm 115gr 50rd $18.99'), { price: 18.99, rest: 'Federal 9mm 115gr 50rd' });
		assert.equal(extractPrice('Glock 19 - $1,299.00')?.price, 1299);
		assert.equal(extractPrice('PMC 5.56 1000rd 449.00 USD')?.price, 449);
		assert.equal(extractPrice('Sellier 9mm 50rd €17.50', '€')?.price, 17.5);
		assert.equal(extractPrice('Glock 19 Gen 5 9mm 4.02" 15rd'), null);
	});

	it('reads an ammo line', () => {
		const line = readAmmoLine('- Federal 9mm 115gr FMJ 50rd | $18.99');
		assert.ok(line);
		assert.equal(line.title, 'Federal 9mm 115gr FMJ 50rd');
		assert.equal(line.rounds, 50);
		assert.equal(line.caliber?.id, '9x19mmparabellum');
		assert.equal(line.costPerRound?.toFixed(4), '0.3798');
		assert.equal(readAmmoLine('Federal 9mm 115gr FMJ 50rd'), null);
		assert.equal(readAmmoLine('Mystery ammo $10')?.rounds, null);
	});
});

describe('cost per round', () => {
	it('writes the line from the dialog', () => {
		assert.equal(
			costPerRoundLine({ price: 18.99, rounds: 50, title: 'Federal 9mm 115gr FMJ 50rd' }, '$'),
			'Federal 9mm 115gr FMJ 50rd — $18.99 — $0.38/rd',
		);
		assert.equal(costPerRoundLine({ price: 289.99, rounds: 1000 }, '$'), '$289.99 / 1,000 rounds = $0.29/rd');
		assert.equal(costPerRoundLine({ price: 10, rounds: 0 }, '$'), null);
		assert.equal(costPerRoundLine({ price: NaN, rounds: 50 }, '$'), null);
	});

	it('appends cost per round to selected lines', () => {
		const sel = ['Federal 9mm 115gr FMJ 50rd $18.99', 'Winchester 9mm 1000 Round Case $289.99 — $0.29/rd', 'Mystery $10', '', 'notes'].join('\n');
		const r = appendCostPerRound(sel, '$');
		assert.equal(r.changed, 1);
		assert.equal(r.missingRounds, 1);
		assert.equal(
			r.text,
			['Federal 9mm 115gr FMJ 50rd $18.99 — $0.38/rd', 'Winchester 9mm 1000 Round Case $289.99 — $0.29/rd', 'Mystery $10', '', 'notes'].join('\n'),
		);
		assert.equal(appendCostPerRound('Glock 19 Gen 5', '$').changed, 0);
	});
});

describe('range log table', () => {
	const S = { ...DEFAULT_SETTINGS };

	it('builds a table with the date and empty cells', () => {
		const row = rangeLogRowFromText('', '2026-11-30', S);
		assert.equal(
			rangeLogTable(row),
			'| Date | Firearm | Caliber | Ammo | Rounds | Distance | Notes |\n|---|---|---|---|---|---|---|\n| 2026-11-30 |  |  |  |  |  |  |\n',
		);
	});

	it('pre-fills from a firearm title', () => {
		const row = rangeLogRowFromText('Glock 19 Gen 5 MOS 9mm 4.02in 15rd', '2026-11-30', S);
		assert.equal(row.firearm, 'Glock 19 Gen 5 MOS');
		assert.equal(row.caliber, '9×19mm Parabellum');
		assert.equal(row.ammo, '');
	});

	it('pre-fills from an ammo title, with a link when asked', () => {
		const row = rangeLogRowFromText('Federal 9mm 115gr FMJ 50rd $18.99', '2026-11-30', { ...S, linkCalibers: true });
		assert.equal(row.ammo, 'Federal 9mm 115gr FMJ 50rd');
		assert.equal(row.rounds, '50');
		assert.equal(row.caliber, '[9×19mm Parabellum](https://gunsnprices.com/ammo/handgun-ammo/9-19mm-parabellum)');
		assert.equal(row.firearm, '');
	});

	it('pre-fills from a bare caliber and escapes pipes', () => {
		assert.equal(rangeLogRowFromText('9mm Luger', '2026-11-30', S).caliber, '9×19mm Parabellum');
		assert.equal(rangeLogRowFromText('9mm Luger', '2026-11-30', S).firearm, '');
		const table = rangeLogTable({ ...rangeLogRowFromText('', '2026-11-30', S), notes: 'a | b' });
		assert.match(table, /a \\\| b/);
	});
});

describe('caliber normalization', () => {
	it('knows what is only a caliber', () => {
		assert.equal(isCaliberOnly('9mm Luger'), true);
		assert.equal(isCaliberOnly('300 BLK'), true);
		assert.equal(isCaliberOnly('9mm 115gr FMJ'), false);
		assert.equal(isCaliberOnly('Glock 19'), false);
		assert.equal(isCaliberOnly(''), false);
	});

	it('rewrites calibers and leaves everything else alone', () => {
		assert.deepEqual(normalizeCalibersInText('9mm Luger'), { text: '9×19mm Parabellum', changed: 1 });
		assert.deepEqual(normalizeCalibersInText('caliber: 6.5 CM'), { text: 'caliber: 6.5mm Creedmoor', changed: 1 });
		assert.deepEqual(normalizeCalibersInText('| 7.62x39 | 30-06 |'), { text: '| 7.62x39mm | .30-06 Springfield |', changed: 2 });
		assert.deepEqual(normalizeCalibersInText('- **300 BLK**'), { text: '- **.300 AAC Blackout**', changed: 1 });
		assert.deepEqual(normalizeCalibersInText('9mm 115gr FMJ'), { text: '9mm 115gr FMJ', changed: 0 });
		assert.deepEqual(normalizeCalibersInText('9×19mm Parabellum'), { text: '9×19mm Parabellum', changed: 0 });
		assert.deepEqual(normalizeCalibersInText('9mm Luger\n45 ACP\n'), { text: '9×19mm Parabellum\n.45 ACP\n', changed: 2 });
	});
});
