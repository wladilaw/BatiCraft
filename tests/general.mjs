// GL-001 et GL-005 · Grand livre, balance et écritures manuelles dans le journal Dossier-8.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const modules = await Promise.all([
  'ledger', 'postings', 'matching', 'supply', 'cab-pack', 'statements', 'general',
].map(name => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8')));
const { General, Supply, Matching, Statements } = runInNewContext(
  [...modules, '({General, Supply, Matching, Statements})'].join('\n'),
  { vat: ['0','10','20'], Blob, TextEncoder },
);
const from = '2026-01-01', date = '2026-03-16', to = '2026-12-31';
const book = () => ({ papers: new Map(), receipts: new Map(), remittances: [], company: 'Test' });
function withInvoice() {
  const ledger = book();
  ledger.papers.set('F1', {
    ref:'F1', date, kind:'invoice', label:'Facture', party:'C1', quote:{client:'Client test'},
    gross:12000n, ht:10000n, vat:2000n, taxes:[{rate:'20',ht:10000n,vat:2000n,ttc:12000n}],
  });
  return ledger;
}
const replay = (...events) => Supply.replay(JSON.parse(JSON.stringify(events)), [], []);
const build = (events, period = {}, ledger = book()) =>
  General.build(ledger, replay(...events), { from, to, ...period });
const line = (account, accountName, amount, party = '', name = '') => ({
  account, accountName, party, name,
  debit: amount > 0n ? String(amount) : '0',
  credit: amount < 0n ? String(-amount) : '0',
});
const bank = n => line('512000', 'Banque', n);
const fees = n => line('627000', 'Frais bancaires', n);
const entry = (ref, lines, when = date, journal = 'OD') => ({
  op: 'glEntry', ref, date: when,
  data: { journal, piece: 'P-' + ref, label: 'Saisie ' + ref, pieceDate: when, lines },
});
const opening = entry('AN1', [bank(10000n), line('101000', 'Capital', -10000n)], from, 'AN');
const od = entry('OD1', [fees(325n), bank(-325n)]);
const reverse = (source = od.ref, ref = 'CP1', when = to) => ({
  op: 'glReverse', ref, date: when, data: { source, memo: 'Doublon de saisie' },
});
const amend = (event, patch) => ({...event, data: {...event.data, ...patch}});

test('GL-005 · import strict des dates, pièces, journaux et lignes', () => {
  for (const patch of [
    {journal:'VE'}, {journal:'BQ'}, {piece:''}, {piece:' mal cadrée'}, {piece:'a'.repeat(81)},
    {label:'A\nB'}, {label:'a'.repeat(161)}, {pieceDate:'2026-02-29'}, {pieceDate:to},
    {lines:[bank(15n)]}, {lines:Array(51).fill(od.data.lines).flat()},
    {source:'OD9'}, {balance:'0'},
  ]) assert.throws(() => replay(amend(od, patch)));
  assert.throws(() => replay({...od, date:'2026-02-30'}), /date/);
  assert.throws(() => replay({...od, ref:'OD/1'}), /Référence/);
  assert.throws(() => replay({...od, credit:'325'}), /champ/);
  for (const patch of [
    {account:'512'}, {account:'810000'}, {account:'12345678901'}, {account:512000},
    {accountName:''}, {debit:325}, {debit:'0325'}, {debit:'-325'}, {debit:'3,25'},
    {debit:'0'}, {credit:'325'}, {letter:'A'}, {party:'CLI'}, {name:'Seul'},
    {party:'cli',name:'Client'}, {account:'401000'}, {account:'411001'},
  ]) {
    const lines = [{...fees(325n), ...patch}, bank(-325n)];
    assert.throws(() => replay(entry('OD2', lines)), /Ligne 1/);
  }
});

test('GL-005 · équilibre au centime, plafonds par écriture et cumuls exacts en BigInt', () => {
  const max = 9007199254740991n;
  assert.throws(() => replay(entry('E', [fees(max), bank(1n-max)])), /déséquilibrée/);
  assert.throws(() => replay(entry('E', [fees(max+1n), bank(-max-1n)])), /montant/);
  assert.throws(() => replay(entry('E', [fees(max), bank(-max), fees(1n), bank(-1n)])), /limite/);
  assert.throws(() => replay(entry('E', [bank(50n), bank(-50n)])), /contrepartie/);
  const hundred = Array(50).fill([fees(1n),bank(-1n)]).flat();
  const result = build([entry('A', [fees(max), bank(-max)]), entry('B', hundred)]);
  assert.equal(result.debit, max + 50n);
  assert.equal(result.credit, max + 50n);
  assert.equal(result.totals.find(g => g.account === '512000').balance, -max - 50n);
  assert.equal(result.rows.at(-1).id, 'OD/B/100');
});

test('GL-005 · unicité des références et cohérence des intitulés au rejeu', () => {
  const second = entry('OD2', od.data.lines);
  assert.throws(() => replay(od, od), /Référence/);
  assert.throws(() => replay(od, amend(second, {piece:'p-od1'})), /pièce/);
  assert.throws(() => replay(od, entry('OD2', [
    {...fees(325n),accountName:'Autres frais'}, bank(-325n),
  ])), /intitulé/);
  assert.throws(() => replay(entry('OD2', [
    fees(200n), {...fees(125n),accountName:'Autres frais'}, bank(-325n),
  ])), /intitulé/);
  const data = build([opening, amend(od, {piece:opening.data.piece})]);
  assert.equal(data.count, 2);
  assert.equal(data.issues.length, 0);
  const renamed = build([entry('OD3', [fees(200n), {...bank(-200n),accountName:'Ancienne banque'}])]);
  assert.ok(renamed.issues.some(i => i.ref === 'OD3' && i.reason.includes('512000')));
});

test('GL-005 · à-nouveaux réservés aux classes de bilan et au premier jour sélectionné', () => {
  for (const code of ['627000', '704000'])
    assert.throws(() => replay(entry('AN2', [bank(1n), line(code,'Compte',-1n)], from,'AN')), /bilan/);
  const day = build([opening, od], {to:from});
  assert.equal(day.opening, true);
  assert.equal(day.debit, 10000n);
  assert.equal(day.count, 1);
  const later = build([opening, od], {from:date});
  assert.equal(later.opening, false);
  assert.equal(later.issues.length, 0);
  assert.equal(later.debit, 325n);
  const early = build([opening, od], {from:'2025-12-31'});
  assert.equal(early.opening, false);
  assert.equal(early.count, 1);
  assert.ok(early.issues.some(i => i.ref === 'AN1' && i.reason.includes('début')));
  for (const period of [{from:to,to:date}, {to:'2026-02-29'}, {from:''}])
    assert.throws(() => build([od], period), /période/);
});

test('GL-005 · contrepassation immuable, datée et reconstruite depuis les lignes d’origine', () => {
  const c = reverse();
  const supply = replay(od, c), state = supply.accounting;
  assert.equal(state.reversed.get('OD1'), c.ref);
  const original = state.records.get('OD1'), correction = state.records.get(c.ref);
  assert.equal(original.lines[0].debit, 325n);
  assert.equal(original.lines[1].credit, 325n);
  assert.equal(correction.source, 'OD1');
  assert.equal(correction.piece, c.ref);
  assert.equal(correction.pieceDate, to);
  assert.match(correction.label, /Doublon de saisie/);
  for (const [i,r] of original.lines.entries())
    assert.deepEqual({...correction.lines[i]}, {...r,debit:r.credit,credit:r.debit});
  assert.equal(JSON.stringify(supply.log), JSON.stringify([od,c]));
  assert.equal(build([od,c], {to:date}).debit, 325n);
  const year = build([od,c]);
  assert.equal(year.debit, 650n);
  assert.ok(year.totals.every(g => g.balance === 0n));
  assert.equal(build([od,c], {from:to}).rows[0].source, od.ref);
  const reopened = build([opening, reverse('AN1','CP2',from)]);
  assert.ok(reopened.rows.every(r => r.journal === 'AN' && r.date === from));
  assert.ok(reopened.totals.every(g => g.balance === 0n));
});

test('GL-005 · rejet des corrections falsifiées, multiples, antidatées ou sans motif', () => {
  const cp = reverse();
  for (const data of [{lines:od.data.lines}, {memo:''}, {memo:' '}, {source:'FICTIVE'}, {journal:'OD'}])
    assert.throws(() => replay(od, amend(cp, data)));
  assert.throws(() => replay(cp, od), /absente/);
  assert.throws(() => replay(od, reverse('OD1','CP2',from)), /postérieure/);
  assert.throws(() => replay(od, cp, reverse('OD1','CP2')), /déjà/);
  assert.throws(() => replay(od, cp, reverse('CP1','CP2')), /contrepassée/);
  assert.throws(() => replay(opening, reverse('AN1')), /ouverture/);
  assert.throws(() => replay(od, {op:'void',ref:'X',date:to,source:'OD1',note:'Annuler'}), /annulable/);
  const collision = amend(entry('OD2',od.data.lines), {piece:'cp1'});
  assert.throws(() => replay(od, collision, cp), /pièce/i);
  assert.throws(() => replay(od, cp, collision), /pièce/i);
});

test('GL-005 · seules les écritures d’ouverture encore actives comptent pour les à-nouveaux', () => {
  const second = entry('AN2', opening.data.lines, from, 'AN');
  const partial = [opening, second, reverse('AN1','CP1',from)];
  assert.equal(build(partial).opening, true);
  const fullyReversed = build([...partial, reverse('AN2','CP2',from)]);
  assert.equal(fullyReversed.opening, false);
  assert.equal(Statements.build(fullyReversed).opening, false);
  assert.equal(fullyReversed.count, 4);
  assert.ok(fullyReversed.totals.every(g => g.balance === 0n));
});

test('GL-005 · double emploi entre OD active et facture client ou pièce externe fournisseur', () => {
  const duplicate = data => data.issues.some(i => i.reason.includes('double emploi'));
  const ledger = withInvoice();
  const same = amend(od, {piece:'F1'});
  assert.equal(duplicate(build([od], {}, ledger)), false);
  assert.equal(duplicate(build([same], {}, ledger)), true);
  assert.equal(duplicate(build([same,reverse()], {to:date}, ledger)), true);
  assert.equal(duplicate(build([same,reverse()], {}, ledger)), false);

  const supply = replay(amend(od, {piece:'EXT-17'}));
  supply.vendors.set('V1', {name:'Négoce test',kind:'supplier'});
  supply.bills.set('AC1', {ref:'AC1',document:'EXT-17',vendor:'V1',date,amount:'10000'});
  supply.cabinet.reviews.set('buy/AC1', {side:'buy',source:'AC1',tax:'2000'});
  const purchases = General.build(book(), supply, {from,to});
  assert.ok(purchases.rows.some(r => r.ref === 'AC1' && r.pieceRef === 'EXT-17'));
  assert.equal(duplicate(purchases), true);
});

test('GL-001 · les incohérences de nom sont isolées par compte auxiliaire et code tiers', () => {
  const conflict = data => data.issues.some(i => i.reason.includes('noms différents'));
  const posting = (ref, account, party, name) => entry(ref, [
    line(account, account === '411000' ? 'Clients' : 'Fournisseurs', 325n, party, name),
    bank(-325n),
  ]);
  const client = posting('C','411000','T1','Client test');
  const vendor = posting('V','401000','T1','Fournisseur test');
  const other = posting('C2','411000','T2','Autre société');
  assert.equal(conflict(build([client,vendor,other])), false);
  for (const account of ['411000','401000']) {
    const changed = posting('OD9',account,'T1','Nom inattendu');
    assert.equal(conflict(build([client,vendor,changed])), true);
  }
  const changed = posting('OD9','411000','C1','Nom différent de la vente');
  assert.equal(conflict(build([changed], {}, withInvoice())), true);
});

test('GL-001 · lignes triées, cumuls intercalés, balance et absence de mutation', () => {
  const data = build([od, reverse(), opening]);
  assert.deepEqual(Array.from(data.rows,r => r.id), [
    'AN/AN1/1','AN/AN1/2','OD/OD1/1','OD/OD1/2','OD/CP1/1','OD/CP1/2',
  ]);
  const running = General.running(data.rows);
  assert.deepEqual(Array.from(running,r => r.balance), [10000n,-10000n,325n,9675n,0n,10000n]);
  assert.ok(data.rows.every(r => !Object.hasOwn(r,'balance')));
  assert.deepEqual(Array.from(data.totals,g => [g.account,g.count,g.debit,g.credit,g.balance]), [
    ['101000',1,0n,10000n,-10000n], ['512000',3,10325n,325n,10000n], ['627000',2,325n,325n,0n],
  ]);
  const supply = replay(od);
  supply.accounting.records.get(od.ref).lines[0].debit++;
  assert.throws(() => General.build(book(), supply, {from,to}), /déséquilibrée/);
});

test('GL-001 · vente, opération manuelle et lettrage rejoués dans la même période', () => {
  const ledger = withInvoice();
  const paid = entry('OD2', [bank(12000n), line('411000','Clients',-12000n,'C1','Client test')], to);
  const data = build([paid, od], {}, ledger);
  assert.equal(data.count, 3);
  assert.equal(data.rows[0].id, 'VE/F1/1');
  assert.equal(data.rows[0].pieceRef, 'F1');
  assert.equal(data.rows[0].pieceDate, date);
  const rows = data.rows.filter(r => r.account === '411000');
  const match = {op:'glMatch', ref:'LT1', date:to, data:Matching.draft(rows,data.accounts)};
  const events = [paid,od,match];
  const marked = build(events, {}, ledger);
  assert.equal(marked.debit, 24325n);
  assert.deepEqual(Array.from(marked.rows.filter(r => r.letter), r => r.id), ['VE/F1/1','OD/OD2/2']);
  assert.equal(marked.totals.find(g => g.account === '411000').balance, 0n);
  assert.equal(General.ledgerCsv(marked.rows).split(';"A";"2026-12-31"').length, 3);
  for (const period of [{to:date},{from:to}]) {
    const partial = build(events, period, ledger);
    assert.ok(partial.rows.every(r => !r.letter && !r.letterDate));
  }
  const stale = build(events, {}, book());
  assert.ok(stale.issues.some(i => i.ref === 'LT1'));
  assert.ok(stale.rows.every(r => !r.letter));
});

test('GL-002 · contrepasser une OD lettrée alerte sans réécrire la lettre d’origine', () => {
  const ledger = withInvoice();
  const paid = entry('OD2', [bank(12000n), line('411000','Clients',-12000n,'C1','Client test')]);
  const data = build([paid], {}, ledger);
  const rows = data.rows.filter(r => r.account === '411000');
  const match = {op:'glMatch', ref:'LT1', date, data:Matching.draft(rows,data.accounts)};
  const events = [paid,match,reverse('OD2')];
  const alert = d => d.issues.some(i => i.reason.includes('lettrage'));
  assert.equal(alert(build(events, {to:date}, ledger)), false);
  const corrected = build(events, {}, ledger);
  assert.equal(alert(corrected), true);
  assert.deepEqual(Array.from(corrected.rows.filter(r => r.letter), r => [r.id,r.letter,r.letterDate]), [
    ['VE/F1/1','A',date], ['OD/OD2/2','A',date],
  ]);
  const undo = {op:'glUnmatch',ref:'DL1',date:to,data:{source:'LT1',reason:'Contrepassation'}};
  assert.equal(alert(build([...events,undo], {}, ledger)), false);
});

test('GL-001 · export des montants signés, balance débiteur/créditeur et archive de travail', async () => {
  const data = build([opening, amend(od, {label:'=TEST("pièce";2)'})]);
  const ledger = General.ledgerCsv(data.rows), trial = General.trialCsv(data);
  assert.ok(ledger.startsWith('\uFEFF"Compte";"Intitulé";"Date"'));
  assert.ok(ledger.includes(`"'=TEST(""pièce"";2)"`));
  assert.ok(ledger.includes('"OD1";"P-OD1";"2026-03-16"'));
  assert.ok(ledger.includes(';0,00;3,25;96,75;"";""\r\n'));
  assert.ok(ledger.includes(';0,00;100,00;-100,00;"";""\r\n'));
  assert.deepEqual(trial.trimEnd().split('\r\n').slice(1), [
    '"101000";"Capital";0,00;100,00;0,00;100,00',
    '"512000";"Banque";100,00;3,25;96,75;0,00',
    '"627000";"Frais bancaires";3,25;0,00;3,25;0,00',
  ]);
  const zip = General.archive(data);
  assert.equal(zip.type, 'application/zip');
  const bytes = Buffer.from(await zip.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  for (const text of ['Lire-moi.txt','Grand-livre.csv','Balance.csv','Etats.csv','Controles.csv',ledger,trial])
    assert.ok(bytes.includes(text), text);
});
