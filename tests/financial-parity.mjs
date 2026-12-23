// FAC-011/012/013 et PRX-002. L’oracle ne consulte aucune fonction de calcul
// du pont. Ses résultats sont confrontés aux seules pièces et prix publics.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, type = 'utf8') => readFile(new URL('../' + path, import.meta.url), type);
const { instance } = await WebAssembly.instantiate(await load('target/bridge.wasm', null));
const modules = ['acceptance', 'consumer', 'france', 'ledger', 'tender', 'texts', 'variants',
  'supply', 'quotes', 'choices', 'quote-pricing', 'app'];
const scripts = await Promise.all(modules.map(s => load('ui/' + s + '.js')));
const { SalesBook, QuotePricing } = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') + '\nwasm=bridge; ({SalesBook,QuotePricing})', {
    bridge:instance.exports,
    document:{ querySelectorAll:() => [], getElementById:() => ({}), addEventListener() {} },
    window:{ location:{hash:''}, addEventListener() {} },
  });

const rounded = (n, d) => n / d + (2n * (n % d) >= d ? 1n : 0n);
const percent = (n, bp) => rounded(n * BigInt(bp), 10000n);
const euro = n => (n / 100n) + ',' + String(n % 100n).padStart(2, '0');
const row = (price, tax = '20') => ({
  ref:'F', name:'Finition', price, tax, q:'1', unit:'m²', disc:'0', hidden:false, option:false,
});
const date = '2026-10-10';
const quote = rows => ({
  ref:'D1', title:'Mur', client:'Client fictif', business:'Société fictive', date, site:'Cour', notes:'', image:'',
  groups:[{ name:'Travaux', option:false, rows }],
});
const link = {date, quote:'D1', party:'CLIENT'};
const step = (ref, bps, fields = {}) => ({
  ...link, ref, op:'progress', bps, first:date, count:1, ...fields,
});
const replay = (q, events) => SalesBook.replay(instance.exports, [q], events);

test('FAC-012 · chaque situation suit les cumuls HT et TVA au centime, après remise et acomptes', () => {
  for (let i = 0n; i < 32n; i++) {
    // Une ligne par taux, avec des fractions de centime distinctes.
    const a = 12501n + i, b = 6707n - i;
    const q = quote([
      {...row(euro(a)), q:'2,125', disc:'12,5'},
      {...row(euro(b), '5,5'), q:'1,5', disc:'5'},
      {...row('150','10'), option:true},
    ]);
    q.deductions = [{rate:'20', amount:'101', reason:'Retrait fictif'}];
    const htA = rounded(a * 2125n * 8750n, 10000000n) - 101n;
    const htB = rounded(b * 1500n * 9500n, 10000000n);
    const totals = bp => {
      const first = percent(htA,bp), second = percent(htB,bp);
      const ht = first + second;
      const vat = percent(first,2000) + percent(second,550);
      return {ht, vat, gross:ht + vat};
    };
    const whole = totals(10000), amount = 4003n + i;
    const deposit = {...link, ref:'AC', op:'deposit', cashed:date,
      mode:'Virement', memo:'', amount:String(amount)};
    const stages = [2222,5000,8765,10000].map((bp,k) =>
      step('S'+k,bp,{policy:'proportional', ...(k ? {} : {depositBasis:'gross'})}));
    const {papers} = replay(q,[deposit,...stages]);
    let previous = totals(0), used = 0n;
    for (const stage of stages) {
      const invoice = papers.get(stage.ref), now = totals(stage.bps);
      const collected = rounded(amount * now.gross, whole.gross);
      const gross = now.gross - previous.gross, applied = collected - used;
      assert.deepEqual([invoice.ht,invoice.vat,invoice.gross,invoice.deposit,invoice.due],
        [now.ht - previous.ht,now.vat - previous.vat,gross,applied,gross - applied],
        'Série ' + i + ', situation ' + stage.ref);
      previous = now;
      used = collected;
    }
    assert.equal(used,amount);
  }
});

test('FAC-011/013 · 50 m², retrait au même taux puis solde sans double déduction', () => {
  const q = quote([{...row('20'), q:'50'}]);
  const first = step('S1',2000,{lineBps:[2000]});
  const withdrawal = {ref:'AVT', name:'Part non réalisée', q:'1', unit:'forfait',
    price:'100', tax:'20', proof:'Accord fictif', approved:date, reduction:true};
  // Le nouveau marché est de 900 € HT. La deuxième période vaut
  // (25 − 10) × 20 − 100 = 200 € HT. Le cumul de 400/900 donne 44,44 %.
  const second = step('S2',4444,{lineBps:[5000,10000], extras:[withdrawal]});
  const events = [first,second,step('S3',10000)];
  const saved = structuredClone(events);
  const {papers} = replay(q,events);
  assert.deepEqual(events.map(e => papers.get(e.ref).gross), [24000n,24000n,60000n]);
  assert.equal(papers.get('S2').rows.at(-1).net,-10000n);
  assert.equal(papers.get('S3').rows.at(-1).net,0n);
  assert.throws(() => replay(q,[first,{...second,lineBps:[1999,10000]}]));
  assert.deepEqual(events,saved);
});

test('PRX-002 · premier prix unitaire au centime qui couvre le seuil après remise', () => {
  for (const qty of [500n,1000n,2125n,3210n]) {
    const costs = [53n,29n,17n];
    const [a,b,c] = costs.map(n => rounded(qty * n, 1000n));
    const cost = a + b + c;
    const q = quote([{...row('10'), q:String(Number(qty)/1000), disc:'12,5',
      supplies:euro(costs[0]), labour:euro(costs[1]), fees:euro(costs[2])}]);
    const original = structuredClone(q);
    const cases = [
      [{mode:'margin',margin:'20'}, sale => (sale - cost) * 100n >= sale * 20n],
      [{mode:'markup',margin:'25'}, sale => (sale - cost) * 100n >= cost * 25n],
      [{mode:'markup',margin:'20'}, sale => (sale - cost) * 100n >= cost * 20n],
      [{mode:'coefficients',supplies:'1,125',labour:'1,25',fees:'1,5'},
        sale => sale * 1000n >= a * 1125n + b * 1250n + c * 1500n],
    ];
    for (const [rule, good] of cases) {
      // Recherche exhaustive délibérément distincte de l’inversion algébrique.
      const sale = price => rounded(qty * price * 8750n, 10000000n);
      let expected = 0n;
      while (expected < 1000n && !good(sale(expected))) expected++;
      assert.ok(expected < 1000n);
      const input = {...rule, selected:['0-0'], onlyRaise:false};
      const {after} = QuotePricing.plan(q,input);
      assert.equal(after.items[0].price,expected);
      assert.equal(after.ht,sale(expected));
      assert.equal(after.total.margin,sale(expected) - cost);
      assert.equal(QuotePricing.plan(q,{...input,onlyRaise:true}).changes,0);
    }
    assert.throws(() => QuotePricing.plan(q,{mode:'margin',margin:'100',selected:['0-0']}));
    assert.deepEqual(q,original);
  }
});
