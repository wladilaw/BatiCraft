import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const load = (name) => readFile(new URL('../ui/' + name + '.js', import.meta.url), 'utf8');
const [ledger, supply, contacts] = await Promise.all(['ledger', 'supply', 'contacts'].map(load));
const { Contacts, Supply } = runInNewContext(
  [ledger, supply, contacts, '({Contacts,Supply})'].join('\n'),
  {
    dateText: (d) => d.split('-').reverse().join('/'),
  },
);
const quotes = ['D-1', 'D-2', 'D-3'].map((ref, i) => ({
  ref,
  date: '2026-03-0' + (i + 1),
  title: 'Affaire ' + ref,
  site: 'Épernay',
  client: i === 2 ? 'Fernand' : 'Homonyme',
  business: 'Entreprise',
}));
const entries = quotes.map((q, i) => ({
  op: 'contact',
  ref: 'CT-' + i,
  source: q.ref,
  date: '2026-03-05',
  billing: 'Adresse ' + q.ref,
  delivery: 'Livraison ' + q.ref,
  rep: i === 2 ? 'Margot' : 'Léa',
  custom: i === 2 ? 'CENTRE' : 'EST',
}));
const db = Supply.replay(entries, [], quotes);
const list = Contacts.profiles(quotes, db.contacts, new Map());
test('TIE-001 · conserver deux fiches homonymes et les adresses distinctes après relecture', () => {
  const edited = { ...entries[0], ref: 'CT-4', billing: 'Nouveau siège' };
  const reloaded = Supply.replay([...entries, edited], [], quotes);
  assert.equal(Contacts.filter(list, 'Homonyme', '', '').length, 2);
  assert.equal(reloaded.contacts.get('D-1').billing, 'Nouveau siège');
  assert.equal(reloaded.contacts.get('D-1').delivery, 'Livraison D-1');
  assert.equal(reloaded.contacts.get('D-2').billing, 'Adresse D-2');
  assert.equal(db.contacts.get('D-1').billing, 'Adresse D-1');
  assert.throws(() => Supply.replay([{ ...edited, source: 'INCONNU' }], [], quotes), /devis/);
  assert.throws(
    () => Supply.replay([{ ...edited, billing: 'x'.repeat(141) }], [], quotes),
    /adresse/,
  );
});
test('TIE-002 · historique par représentant, nature de pièce et dates incluses', () => {
  const lea = Contacts.filter(list, '', 'Léa', '');
  assert.equal(lea.length, 2);
  assert.equal(Contacts.filter(list, '', 'Margot', '').length, 1);
  const papers = new Map([
    [
      'A-01',
      {
        ref: 'A-01',
        quote: quotes[0],
        date: '2026-03-14',
        kind: 'credit',
        label: 'Avoir',
        ht: 930n,
      },
    ],
  ]);
  const sites = [{ ref: 'D-2', start: '2026-03-10', status: 'active', sold: '13000' }];
  const events = Contacts.history(lea, sites, papers, () => ({ ht: 13000n }));
  assert.equal(events.length, 4);
  assert.equal(Contacts.inPeriod(events, 'quote', '', '').length, 2);
  assert.equal(Contacts.inPeriod(events, 'site', '2026-03-10', '2026-03-10')[0].ht, 13000n);
  assert.equal(Contacts.inPeriod(events, 'paper', '', '')[0].ht, -930n);
  assert.equal(Contacts.inPeriod(events, 'quote', '2026-03-02', '')[0].ref, 'D-2');
});
test('TIE-003 · une lettre distincte par fiche, champs inconnus ou absents refusés', () => {
  const recipients = Contacts.filter(list, '', 'Léa', '');
  const letters = Contacts.merge('{devis} — {facturation} — {livraison}', recipients, '2026-03-01');
  assert.equal(letters[0], 'D-1 — Adresse D-1 — Livraison D-1');
  assert.equal(letters[1], 'D-2 — Adresse D-2 — Livraison D-2');
  assert.equal(
    Contacts.merge('{reference}', [{ ...recipients[0], custom: '{client}' }], '2026-03-01')[0],
    '{client}',
  );
  assert.throws(() => Contacts.merge('{mail}', list, '2026-03-01'), /inconnu/);
  assert.throws(() => Contacts.merge('{client', list, '2026-03-01'), /accolades/);
  assert.throws(
    () => Contacts.merge('{livraison}', [{ ...list[0], delivery: '' }], '2026-03-01'),
    /Complétez/,
  );
});
test('DOS-003 · recherche par référence personnalisée et accents', () => {
  assert.equal(Contacts.filter(list, '', '', 'EST').length, 2);
  assert.equal(Contacts.filter(list, 'epernay est lea', '', '').length, 2);
  assert.equal(Contacts.filter(list, '', 'Margot', 'EST').length, 0);
});
