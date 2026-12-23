import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const modules = await Promise.all(['ledger', 'supply', 'fec'].map((m) =>
  readFile(new URL('../ui/' + m + '.js', import.meta.url), 'utf8')));
const Fec = runInNewContext(modules.join('\n') + '\nFec');
const accounts = { client: '411000', vendor: '401000' };
const build = (rows) => Fec.prepare({ accounts, rows, issues: [] });
function pair(args = {}, amount = 12001n) {
  const entry = {
    journal: 'VE', ref: 'F-1', label: 'Travaux', date: '2026-02-01',
    party: 'C1', name: 'Société fictive', pieceDate: '2026-01-25', pieceRef: 'FC-1', ...args,
  };
  return [
    { ...entry, account: '411000', accountName: 'Clients', debit: amount, credit: 0n,
      letter: 'A', letterDate: '2026-03-02' },
    { ...entry, account: '704000', accountName: 'Travaux', debit: 0n, credit: amount },
  ];
}
const officialHeader = 'JournalCode JournalLib EcritureNum EcritureDate CompteNum CompteLib CompAuxNum ' +
  'CompAuxLib PieceRef PieceDate EcritureLib Debit Credit EcritureLet DateLet ValidDate Montantdevise Idevise';
const lines = (number = '1', validation = '20260228') =>
  build(pair()).rows.map((r) => {
    r[2] = number;
    r[15] = validation;
    return r;
  });
const check = (entries, separator = '|') => Fec.inspect('\ufeff' +
  [officialHeader.split(' '), ...entries].map((r) => r.join(separator)).join('\n'));

test('GL-004 · brouillon BIC tabulé sans numéro ni validation simulés', () => {
  const draft = build(pair());
  assert.equal(draft.faults, 0);
  assert.equal(draft.missing, 0);
  assert.equal(draft.count, 1);
  assert.equal(draft.debit, 12001n);
  assert.equal(draft.credit, 12001n);
  const text = Fec.file(draft);
  const [header, first, second, end] = text.split('\r\n');
  assert.equal(header, officialHeader.split(' ').join('\t'));
  assert.deepEqual(first.split('\t'), [
    'VE', 'Ventes', '', '20260201', '411000', 'Clients', 'C1', 'Société fictive', 'FC-1',
    '20260125', 'Travaux', '120,01', '0,00', 'A', '20260302', '', '', '',
  ]);
  assert.deepEqual(second.split('\t').slice(6, 8), ['', '']);
  assert.equal(end, '');
  const review = Fec.inspect(text);
  assert.equal(review.faults, 4);
  assert.match(review.diagnostics[0].message, /Numéro/);
  assert.match(review.diagnostics[1].message, /validation/);
});

test('Banque · compte les justificatifs manquants sans copier la date du mouvement', () => {
  const draft = build(pair({ journal: 'BQ', pieceDate: '', pieceRef: '', ref: 'R-8' }));
  assert.equal(draft.missing, 1);
  assert.equal(draft.faults, 0);
  assert.ok(draft.rows.every((r) => r[8] === 'R-8' && !r[9]));
  assert.equal(Fec.inspect(Fec.file(draft)).faults, 6);
});

test('Une compensation entre deux références ne suffit pas à équilibrer le brouillon', () => {
  const rows = [...pair(), ...pair({ ref: 'F-2' })];
  rows[0].debit++;
  rows[2].debit--;
  const draft = build(rows);
  assert.equal(draft.debit, draft.credit);
  assert.equal(draft.faults, 2);
  assert.throws(() => Fec.file(draft), /Corrigez/);
});

test('Blocage des lignes de travail ambiguës ou dangereuses à ouvrir dans un tableur', () => {
  assert.throws(() => Fec.file(build([])));
  for (const patch of [
    { label: 'a\tb' }, { party: ' =1+2' }, { pieceRef: '＠cmd' }, { name: 'A\rB' },
    { account: '99' }, { journal: 'ZZ' }, { letterDate: '' }, { pieceDate: '2026-02-29' },
    { date: '2026-02-32' }, { debit: -12001n }, { debit: 12001 }, { accountName: '' },
  ]) {
    const rows = pair();
    Object.assign(rows[0], patch);
    assert.throws(() => Fec.file(build(rows)), /Corrigez/);
  }
});

test('Fichier d’essai · BOM, deux séparateurs, montants signés et ordre de validation', () => {
  for (const sep of ['|', '\t']) assert.equal(check(lines(), sep).faults, 0);
  const signed = lines();
  signed[0][11] = signed[1][12] = '-1,20';
  assert.equal(check(signed).debit, -120n);
  assert.equal(check(signed).faults, 0);
  const dates = check([...lines(), ...lines('2', '20260227')]);
  assert.match(dates.diagnostics[0].message, /chronologique/);
  const order = check([...lines('2'), ...lines('1')]);
  assert.match(order.diagnostics[0].message, /Inversion/);
  assert.equal(check([...lines('1'), ...lines('2')]).faults, 0);
});

test('Fichier d’essai · erreurs localisées, bornes du lecteur et champs associés', () => {
  assert.throws(() => check(lines(), ';'), /En-tête/);
  assert.throws(() => Fec.inspect('\n'.repeat(25003)), /25 000/);
  assert.throws(() => Fec.inspect('x'.repeat(5000001)), /volumineux/);
  for (const [field, value] of [
    [1, ''], [3, '20260229'], [4, 'x'], [7, ''], [9, '20260132'], [11, '120.01'],
    [11, '1 234,01'], [11, '0,000'], [11, '0'], [12, '0,99'], [14, ''], [15, '20260227'],
    [16, '15,00'], [17, 'CAD'], [18, 'trop'],
  ]) {
    const changes = lines();
    changes[0][field] = value;
    assert.ok(check(changes).faults > 0, field + ' ' + value);
  }
  const short = check(Array.from({ length: 100 }, () => ['seul']));
  assert.equal(short.faults, 100);
  assert.equal(short.diagnostics.length, 60);
  assert.equal(short.diagnostics[0].line, 2);
});

test('Auxiliaires des OD et à-nouveaux y compris hors du compte collectif par défaut', () => {
  for (const journal of ['OD', 'AN']) {
    const rows = pair({ journal });
    rows[0].account = '411999';
    rows[1].account = '512000';
    rows[1].party = rows[1].name = '';
    const draft = build(rows);
    assert.equal(draft.faults, 0);
    assert.equal(draft.rows[0][6], 'C1');
    assert.equal(draft.rows[1][6], '');
  }
});

test('Le lecteur signale une seconde occurrence du numéro après une autre écriture', () => {
  const report = check([...lines('1'), ...lines('2'), ...lines('1')]);
  assert.match(report.diagnostics[0].message, /non contiguës/);
});
