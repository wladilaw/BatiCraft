// FAC-011 / FAC-012. Même moteur compilé que celui embarqué dans l'atelier.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const bytes = await readFile(new URL('../target/bridge.wasm', import.meta.url));
const {instance} = await WebAssembly.instantiate(bytes, {});
const w = instance.exports;
const invalid = -(2n ** 63n);

test('FAC-011 · les cumuls de sens opposé se compensent au demi-centime', () => {
  for (const n of [1n, 3n, 12345n, 9007199254740991n]) {
    for (const p of [0, 1, 5, 3333, 5000, 9900, 10000]) {
      const expected = (n * BigInt(p) + 5000n) / 10000n;
      assert.equal(w.progress_at(n, p), expected);
      assert.equal(w.progress_at(-n, p), -expected);
    }
  }
  assert.equal(w.progress_at(-1n, 5000), -1n);
  assert.equal(w.progress_at(1n, -1), invalid);
  assert.equal(w.progress_at(2n ** 53n, 1), invalid);
  assert.equal(w.progress_ratio(1n, 3n), 3333);
  assert.equal(w.progress_ratio(0n, 0n), -1);
});

test('FAC-012 · réintégrer les moins-values et la TVA par taux sur le solde', () => {
  for (const p of [1, 100, 999, 3333, 5000, 7777, 9999]) {
    const rows = [[103n,10n,2000,0],[205n,21n,2000,0],[-17n,0n,2000,1],
      [-14n,0n,2000,1],[507n,0n,550,0]];
    assert.equal(w.progress_begin(rows.length), 0);
    for (const row of rows) assert.equal(w.progress_row(...row, p, 10000), 0);
    assert.equal(w.progress_period(0, p, -1, -1, 0n), 0);
    const first = rows.map((_,i) => w.progress_read(0,i));
    const before = [2000,550].map(rate => w.progress_read(2,rate));
    assert.equal(w.progress_period(p,10000,p,-1,0n), 0);
    for (const [i,row] of rows.entries()) assert.equal(first[i] + w.progress_read(0,i), row[0]);
    assert.equal(before[0] + w.progress_read(2,2000), 55n);
    assert.equal(before[1] + w.progress_read(2,550), 28n);
  }
});

test('FAC-013 · un projet refusé ne restitue aucun résultat partiel ou périmé', () => {
  assert.equal(w.progress_begin(1), 0);
  assert.equal(w.progress_row(100000n,0n,2000,0,2000,5000), 0);
  assert.equal(w.progress_summary(2000), 5000);
  assert.equal(w.progress_period(2000,5000,0,-1,0n), 0);
  assert.equal(w.progress_read(0,0), 30000n);
  assert.equal(w.progress_period(2000,5000,0,2000,30001n), -2);
  assert.equal(w.progress_read(0,0), invalid);
  assert.equal(w.progress_read(2,2000), invalid);
  assert.equal(w.progress_begin(2), 0);
  assert.equal(w.progress_row(12n,0n,1000,0,0,10000), 0);
  assert.equal(w.progress_period(0,10000,-1,-1,0n), -1);
  assert.equal(w.progress_read(1,1000), invalid);
  assert.equal(w.progress_begin(1581), -1);
});
