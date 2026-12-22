// Exécuter avec node --test tests/wasm.mjs après compilation du pont.
// Les montants des scénarios fictifs sont exprimés en centimes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";

const bytes = await readFile(new URL("../target/bridge.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const { reset, add, total, wall } = instance.exports;
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const totals = (optional = 0) => [0, 1, 2].map(field => total(optional, field));

beforeEach(() => reset());

test("DEV-001 · remise sur quantité fractionnaire", () => {
  assert.equal(add(2500n, 8000n, 500n, 2000n, 0), 19000n);
  assert.deepEqual(totals(), [19000n, 3800n, 22800n]);
});

test("DEV-002 · TVA arrondie sur le cumul de chaque taux", () => {
  assert.equal(add(1000n, 3n, 0n, 2000n, 0), 3n);
  assert.equal(add(1000n, 100n, 0n, 1000n, 0), 100n);
  assert.equal(add(1000n, 3n, 0n, 2000n, 0), 3n);
  assert.deepEqual(totals(), [106n, 11n, 117n]);
});

test("DEV-004 · isoler la variante puis changer de finition", () => {
  for (const [choice, option] of [[10000n, 14000n], [14000n, 10000n]]) {
    reset();
    assert.deepEqual(totals(), [0n, 0n, 0n]);
    assert.deepEqual(totals(1), [0n, 0n, 0n]);
    assert.equal(add(1000n, choice, 0n, 2000n, 0), choice);
    assert.equal(add(1000n, option, 0n, 2000n, 1), option);
    assert.deepEqual(totals(), [choice, choice / 5n, choice * 6n / 5n]);
    assert.deepEqual(totals(1), [option, option / 5n, option * 6n / 5n]);
  }
});

test("DEV-005 · déduire une porte avant de chiffrer le mur", () => {
  assert.equal(wall(5000n, 3000n, 0n, 0n), 15000n);
  const surface = wall(5000n, 3000n, 1000n, 2000n);
  assert.equal(surface, 13000n);
  assert.equal(add(surface, 8000n, 500n, 2000n, 0), 98800n);
  assert.deepEqual(totals(), [98800n, 19760n, 118560n]);
});

test("Métré · limites de précision et ouvertures impossibles", () => {
  assert.equal(wall(1n, 500n, 0n, 0n), 1n);
  assert.equal(wall(1n, 499n, 0n, 0n), -1n);
  for (const [width, height] of [[1n, 0n], [0n, 1n], [101n, 1n], [1n, 101n], [100n, 100n]]) {
    assert.equal(wall(100n, 100n, width, height), -1n);
  }
  assert.equal(wall(MAX + 1n, 1n, 0n, 0n), -1n);
  assert.equal(wall(MAX, 1000n, 0n, 0n), MAX);
  assert.equal(wall(MAX, 1001n, 0n, 0n), -1n);
});

test("Calcul · remise avant arrondi, centime partagé et remise intégrale", () => {
  assert.equal(add(500n, 1n, 5000n, 0n, 0), 0n);
  assert.equal(add(500n, 1n, 0n, 0n, 0), 1n);
  assert.equal(add(1000n, 100n, 0n, 550n, 0), 100n);
  assert.equal(add(1000n, 1600n, 10000n, 2000n, 0), 0n);
  assert.deepEqual(totals(), [101n, 6n, 107n]);
});

test("Rejet des lignes invalides sans modifier les montants précédents", () => {
  assert.equal(add(1000n, 200n, 0n, 1000n, 0), 200n);
  for (const row of [
    [0n, 1n, 0n, 0n], [-1n, 1000n, 0n, 0n], [1000n, -1n, 0n, 0n],
    [1000n, 1n, 10001n, 0n], [1000n, 1n, 0n, 10001n],
    [MAX + 1n, 1n, 0n, 0n], [1n, MAX + 1n, 0n, 0n], [2000n, MAX, 0n, 0n],
  ]) {
    assert.equal(add(...row, 0), -1n, row.join(";"));
  }
  assert.deepEqual(totals(), [200n, 20n, 220n]);
  assert.deepEqual(totals(1), [0n, 0n, 0n]);
});

test("Conservation exacte des montants en i64 jusqu’à MAX_SAFE_INTEGER", () => {
  assert.equal(add(1000n, MAX, 0n, 0n, 0), MAX);
  assert.deepEqual(totals(), [MAX, 0n, MAX]);
  assert.equal(total(0, 3), -1n);
});

test("Dépassement du TTC isolé sans perte du HT ni du devis retenu", () => {
  assert.equal(add(1000n, 100n, 0n, 1000n, 0), 100n);
  assert.equal(add(1000n, MAX, 0n, 10000n, 1), MAX);
  assert.deepEqual(totals(1), [MAX, MAX, -1n]);
  assert.deepEqual(totals(), [100n, 10n, 110n]);
});
