// MV-002 et FAC-013. Le journal détermine quelles déductions sont possibles.
// La recherche exhaustive ne consulte ni le plafond ni l’aperçu de l’assistant.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const load = (path, type = 'utf8') => readFile(new URL('../' + path, import.meta.url), type);
const {instance} = await WebAssembly.instantiate(await load('target/bridge.wasm', null), {});
const w = instance.exports;
const files = ['acceptance', 'consumer', 'france', 'ledger', 'balance-allowance', 'app'];
const scripts = await Promise.all(files.map(name => load('ui/' + name + '.js')));
const {SalesBook: B, BalanceAllowance: A} = runInNewContext(
  scripts.join('\n').replace(/\nstart\(\);\s*$/, '') + '\nwasm=bridge; ({SalesBook,BalanceAllowance})', {
    bridge:w, document:{querySelectorAll:() => [],getElementById:() => ({}),addEventListener() {}},
    window:{location:{hash:''},addEventListener() {}},
  });

const date = '2026-10-10', link = {date, party:'CLIENT', quote:'DEV1'};
const row = (price, tax) => ({
  ref:'M', name:'Mur', q:'1', unit:'u', price, tax, option:false, hidden:false, disc:'0',
});
const quote = (...rows) => ({
  ref:'DEV1', date, title:'Mur', business:'Atelier fictif', client:'Client fictif',
  groups:[{name:'Clôture',rows}],
});
const advance = amount => ({
  ...link, op:'deposit', ref:'AC', cashed:date, mode:'Virement', amount:String(amount), memo:'',
});
const first = {...link, op:'progress', ref:'S1', bps:4000, first:date, count:1, policy:'proportional', depositBasis:'gross'};
const finish = (rate,amount,bp,count) => ({
  ...link, op:'progress', ref:'S2', bps:10000, first:date, count, policy:'proportional',
  deduction:{rate,amount:String(amount),reason:'Réduction client'},
  ...(bp ? {retention:{bp,date:'2027-12-10'}} : {}),
});
const replay = (q,events) => B.replay(w,[q],events);
const ordinary = inv => inv.dues.reduce((sum,due) => due.retained ? sum : sum + due.amount, 0n);

test('MV-002 · le net visé exclut la retenue et ne touche pas à la première situation', () => {
  const q = quote(row('1000','20'));
  const events = [advance(108000),first];
  const book = replay(q,events), plan = A.prepare(w,book,q);
  const old = structuredClone(book.papers.get('S1'));
  // 720 € TTC à facturer, dont 648 € d’acompte encore disponibles.
  assert.equal(A.forNet(plan,'20',3600n),3000n);
  assert.equal(A.forNet(plan,'20',7201n),0n);
  assert.equal(A.forNet(plan,'20',0n,0,12),6000n);
  assert.equal(A.forNet(plan,'20',1n,0,12),5990n);
  // 71,97 € de réduction TTC est impossible. Laisser 4 centimes, jamais 2.
  assert.equal(A.forNet(plan,'20',3n),5997n);
  const amount = A.forNet(plan,'20',2n,500,2);
  assert.equal(amount,3156n);
  const finalBook = replay(q,[...events,finish('20',amount,500,2)]);
  const end = finalBook.papers.get('S2');
  assert.deepEqual([end.deposit,end.retained,ordinary(end)], [64800n,3411n,2n]);
  assert.deepEqual(structuredClone(finalBook.papers.get('S1')),old);
  assert.deepEqual(structuredClone(book.papers.get('S1')),old);
});

test('FAC-013 · cibler le solde après remplacement du poste restant à un autre taux', () => {
  const q = quote(row('1000','20'));
  const events = [advance(12000),first], book = replay(q,events);
  const common = {q:'1',unit:'u',approved:date,proof:'Accord fictif'};
  const extras = [
    {...common,ref:'AV1',name:'Retrait',reduction:true,price:'600',tax:'20'},
    {...common,ref:'AV2',name:'Nouvelle prestation',price:'500',tax:'10'},
  ];
  const revised = B.amend(w,q,book.chains.get(q.ref),extras,date).base;
  const plan = A.prepare(w,book,q,revised);
  assert.throws(() => A.forNet(plan,'20',34600n,500,2));
  const amount = A.forNet(plan,'10',34600n,500,2);
  assert.equal(amount,10000n);
  const end = {...finish('10',amount,500,2),extras,lineBps:[10000,10000,10000]};
  const inv = replay(q,[...events,end]).papers.get('S2');
  assert.deepEqual([inv.gross,inv.deposit,inv.retained,ordinary(inv)], [44000n,7200n,2200n,34600n]);
  assert.equal(book.chains.get(q.ref).base.gross,120000n);
});

test('MV-002 · comparer chaque cible au meilleur résultat du journal, deux taux et plusieurs échéances', () => {
  const q = quote(row('0,53','20'),row('0,77','5,5'));
  const events = [advance(60),first], book = replay(q,events);
  const plan = A.prepare(w,book,q);
  // Les deux bases restantes à 40 % sont 53 − 21 et 77 − 31 centimes.
  for (const [rate,left] of [['20',32n],['5,5',46n]]) {
    for (const [bp,count] of [[0,1],[0,12],[500,3],[500,12]]) {
      const accepted = [];
      for (let amount=1n; amount<=left; amount++) {
        try {
          const inv = replay(q,[...events,finish(rate,amount,bp,count)]).papers.get('S2');
          accepted.push({amount,net:ordinary(inv)});
        } catch (error) {
          assert.match(error.message, /acomptes dépassent|retenue de garantie est nulle|trop faible pour cet échéancier/);
        }
      }
      assert.ok(accepted.length);
      for (let target=0n; target<=60n; target++) {
        const best = accepted.filter(inv => inv.net >= target).at(-1)?.amount ?? 0n;
        assert.equal(A.forNet(plan,rate,target,bp,count),best,
          'TVA ' + rate + ', retenue ' + bp + ', échéances ' + count + ', cible ' + target);
      }
    }
  }
});

test('MV-002 · rejeter les valeurs hors limites avant toute conversion en entiers WASM', () => {
  const q = quote(row('123','20')), plan = A.prepare(w,replay(q,[]),q);
  for (const target of [1,-1n,9007199254740992n,1n << 64n])
    assert.throws(() => A.forNet(plan,'20',target));
  assert.throws(() => A.forNet(plan,'20',1n,0,13));
  assert.throws(() => A.forNet(plan,'20',1n,2 ** 32,1));
  assert.equal(A.forNet(plan,'20',9007199254740991n),0n);
  assert.equal(A.forNet(plan,'20',0n),12299n);
});
