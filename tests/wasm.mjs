// Exécuter avec node --test tests/wasm.mjs après compilation du pont.
// Les montants des scénarios fictifs sont exprimés en centimes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";

const bytes = await readFile(new URL("../target/bridge.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const { reset, add, total, wall, cost_line, ratio } = instance.exports;
const { invoice_due, installment, allocation, prorata, retention } = instance.exports;
const INVALID_RATIO = -(1n << 63n);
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

test("DEV-006 · frais ajoutés à prix de vente fixe, sans modifier le devis ni ses options", () => {
  const net = add(1000n, 20000n, 0n, 2000n, 0);
  assert.equal(net, 20000n);
  assert.equal(add(1000n, 5000n, 0n, 1000n, 1), 5000n);
  for (const [fees, cost, margin, markup] of [
    [0n, 16000n, 2000n, 2500n],
    [1500n, 17500n, 1250n, 1429n],
  ]) {
    const parts = [0, 1, 2, 3].map(field => cost_line(1000n, 10000n, 6000n, fees, field));
    assert.deepEqual(parts, [10000n, 6000n, fees, cost]);
    assert.equal(ratio(parts[3], net, 0), margin);
    assert.equal(ratio(parts[3], net, 1), markup);
    assert.deepEqual(totals(), [20000n, 4000n, 24000n]);
    assert.deepEqual(totals(1), [5000n, 500n, 5500n]);
  }
});

test("DEV-006 · arrondir chaque catégorie avant de calculer le revient", () => {
  // 0,5 + 1,5 + 2,5 centimes deviennent 1 + 2 + 3, et non 5 centimes.
  const parts = [0, 1, 2, 3].map(field => cost_line(500n, 1n, 3n, 5n, field));
  assert.deepEqual(parts, [1n, 2n, 3n, 6n]);
  assert.equal(cost_line(2500n, 10000n, 6000n, 1500n, 3), 43750n);
});

test("DEV-006 · perte et arrondi signé au demi-point de base", () => {
  assert.equal(ratio(12000n, 11500n, 0), -435n);
  assert.equal(ratio(12000n, 11500n, 1), -417n);
  assert.equal(ratio(20001n, 20000n, 0), -1n);
  assert.equal(ratio(20000n, 19999n, 1), -1n);
  assert.equal(ratio(0n, 20000n, 0), 10000n);
  assert.equal(ratio(20000n, 0n, 1), -10000n);
  assert.equal(ratio(MAX, MAX, 1), 0n);
});

test("DEV-006 · coûts invalides ou supérieurs à la précision disponible", () => {
  assert.equal(cost_line(1000n, MAX, 0n, 0n, 3), MAX);
  assert.equal(cost_line(1000n, MAX, 1n, 0n, 3), -1n);
  assert.equal(cost_line(2000n, MAX, 0n, 0n, 0), -1n);
  assert.equal(cost_line(0n, 1n, 1n, 1n, 3), -1n);
  assert.equal(cost_line(1000n, 1n, 1n, 1n, 4), -1n);
  for (const invalid of [-1n, MAX + 1n]) {
    for (let index = 0; index < 4; index++) {
      const row = [1n, 1n, 1n, 1n];
      row[index] = invalid;
      assert.equal(cost_line(...row, 3), -1n, row.join(";"));
    }
  }
});

test("DEV-006 · distinguer un taux indéfini ou hors limites d’une perte", () => {
  for (const args of [
    [500n, 0n, 0], [0n, 500n, 1], [1n, 1n, 2],
    [-1n, 500n, 0], [500n, -1n, 1], [MAX + 1n, MAX, 0], [MAX, MAX + 1n, 1],
    [MAX, 1n, 0], [1n, MAX, 1],
  ]) {
    assert.equal(ratio(...args), INVALID_RATIO, args.join(";"));
  }
});

test("FAC-003 · déduire une seule fois l’acompte et préserver les deux paniers", () => {
  add(1000n, 100000n, 0n, 2000n, 0);
  add(1000n, 5000n, 0n, 1000n, 1);
  const gross = total(0, 2);
  assert.equal(gross, 120000n);
  const balance = invoice_due(gross, 30000n, 0n);
  assert.equal(balance, 90000n);
  const payment = allocation(40000n, installment(balance, 2, 0));
  assert.equal(invoice_due(gross, 30000n, payment), 50000n);
  assert.equal(invoice_due(gross, 30000n, balance), 0n);
  assert.equal(invoice_due(gross, 30000n, balance + 1n), -1n);
  assert.deepEqual(totals(), [100000n, 20000n, 120000n]);
  assert.deepEqual(totals(1), [5000n, 500n, 5500n]);
});

test("FAC-007 · retenir 5 % du TTC avant acompte et contrôler les bornes", () => {
  const gross = 200000n;
  const withheld = retention(gross, 500);
  assert.equal(withheld, 10000n);
  assert.equal(invoice_due(gross, 30000n, 0n) - withheld, 160000n);
  assert.equal(retention(9n, 500), 0n);
  assert.equal(retention(10n, 500), 1n);
  assert.equal(retention(MAX, 0), 0n);
  assert.equal(retention(MAX, 5000), (MAX + 1n) / 2n);
  assert.equal(retention(MAX, 10000), MAX);
  for (const [value, bp] of [[-1n, 0], [0n, 500], [MAX + 1n, 0], [1n, -1], [1n, 10001]]) {
    assert.equal(retention(value, bp), -1n);
  }
});

test("REG-001 · imputer 150 € sur deux factures de 100 € par priorité", () => {
  let available = 15000n;
  const balances = [10000n, 10000n].map(gross => {
    const applied = allocation(available, gross);
    available -= applied;
    return invoice_due(gross, 0n, applied);
  });
  assert.deepEqual(balances, [0n, 5000n]);
  assert.equal(available, 0n);
  assert.equal(allocation(0n, MAX), 0n);
  assert.equal(allocation(MAX, 0n), 0n);
  assert.equal(allocation(MAX, MAX), MAX);
});

test("REG-002 · conserver le reliquat sur la dernière échéance", () => {
  const split = (amount, count) =>
    Array.from({ length: count }, (_, i) => installment(amount, count, i));
  assert.deepEqual(split(10000n, 3), [3333n, 3333n, 3334n]);
  assert.deepEqual(split(11n, 4), [2n, 2n, 2n, 5n]);
  assert.deepEqual(split(12n, 12), Array(12).fill(1n));
  assert.equal(split(MAX, 12).reduce((a, b) => a + b), MAX);
  assert.equal(installment(MAX, 1, 0), MAX);
  for (const [amount, count, index] of [
    [11n, 12, 0], [100n, 13, 0], [100n, 0, 0], [100n, -1, 0],
    [100n, 3, 3], [100n, 3, -1], [0n, 1, 0],
  ]) {
    assert.equal(installment(amount, count, index), -1n);
  }
});

test("REG-003 · garder le centime manquant sans accepter de trop-perçu", () => {
  assert.equal(invoice_due(10000n, 0n, 9999n), 1n);
  assert.equal(invoice_due(10000n, 1n, 9999n), 0n);
  assert.equal(invoice_due(10000n, 0n, 10001n), -1n);
  assert.equal(invoice_due(10000n, 10001n, 0n), -1n);
  assert.equal(invoice_due(0n, 0n, 0n), -1n);
  assert.equal(invoice_due(MAX, MAX - 1n, 0n), 1n);
});

test("Ventilation · arrondir les cumuls, puis prendre leur différence", () => {
  const parts = [0n, 1n, 2n].map(i => prorata(100n, i * 100n, (i + 1n) * 100n, 300n));
  assert.deepEqual(parts, [33n, 34n, 33n]);
  assert.equal(prorata(1n, 0n, 1n, 2n), 1n);
  assert.equal(prorata(1n, 1n, 2n, 2n), 0n);
  assert.equal(prorata(1n, 1n, 1n, 2n), 0n);
  assert.equal(prorata(0n, 0n, MAX, MAX), 0n);
  assert.equal(prorata(MAX, 1n, MAX, MAX), MAX - 1n);
  for (const args of [[0n, 0n, 0n, 0n], [1n, 2n, 1n, 3n], [1n, 0n, 4n, 3n], [4n, 0n, 1n, 3n]]) {
    assert.equal(prorata(...args), -1n);
  }
});

test("Facturation · bornes des montants en entrée sur chaque fonction", () => {
  for (const value of [-1n, MAX + 1n]) {
    assert.equal(invoice_due(value, 0n, 0n), -1n);
    assert.equal(invoice_due(MAX, value, 0n), -1n);
    assert.equal(invoice_due(MAX, 0n, value), -1n);
    assert.equal(allocation(value, 0n), -1n);
    assert.equal(allocation(0n, value), -1n);
    assert.equal(installment(value, 2, 0), -1n);
    for (let index = 0; index < 4; index++) {
      const row = [1n, 0n, 1n, 1n];
      row[index] = value;
      assert.equal(prorata(...row), -1n, row.join(";"));
    }
  }
});

test("France · délai supplétif et plafonds convenus sur une facture B2B privée", () => {
  const { payment_deadline } = instance.exports;
  assert.equal(payment_deadline(20260801, 20260730, 0), 20260829);
  assert.equal(payment_deadline(20260801, 0, 1), 20260930);
  assert.equal(payment_deadline(20260801, 0, 2), 20260930);
  assert.equal(payment_deadline(20260801, 0, 3), 20261015);
  assert.equal(payment_deadline(20260801, 0, 0), -1);
  assert.equal(payment_deadline(20260229, 0, 1), -1);
  assert.equal(payment_deadline(99991231, 0, 1), -1);
  assert.equal(payment_deadline(20260801, 0, 4), -1);
});

test("France · anniversaire de réception et plafond indépendant des anciennes retenues", () => {
  const { retention_limit, retention_release } = instance.exports;
  assert.equal(retention_release(20261223), 20271223);
  assert.equal(retention_release(20240229), 20250228);
  assert.equal(retention_release(0), -1);
  assert.equal(retention_limit(200000n), 10000n);
  assert.equal(retention_limit(20735n), 1036n);
  assert.equal(retention(20735n, 500), 1037n);
  assert.equal(retention_limit(MAX), MAX / 20n);
  assert.equal(retention_limit(MAX + 1n), -1n);
  assert.equal(retention_limit(-1n), -1n);
});

test("France · rétractation de services et encaissement hors établissement", () => {
  const { consumer_deadline, consumer_payment } = instance.exports;
  assert.equal(consumer_deadline(20260321), 20260407); // Samedi puis lundi de Pâques.
  assert.equal(consumer_deadline(20261218), 20270104); // Jour de l'an puis week-end.
  assert.equal(consumer_deadline(20261223), 20270106);
  assert.equal(consumer_payment(20261223), 20261231);
  assert.equal(consumer_payment(20261224), 20270101);
  for (const bad of [0, -1, 20260229, 99991231]) {
    assert.equal(consumer_deadline(bad), 0);
    assert.equal(consumer_payment(bad), 0);
  }
});

import "./ledger.mjs";
import "./france.mjs";
import "./ops.mjs";
import "./planning.mjs";
import "./sites.mjs";
import "./hub.mjs";
import "./supply.mjs";
import "./purchases.mjs";
import "./catalog-ui.mjs";
import "./assemblies.mjs";
import "./tender.mjs";
import "./contacts.mjs";
import "./journals.mjs";
import "./metre.mjs";
import "./einvoice.mjs";
import "./service.mjs";
import "./sections.mjs";
import "./fulfilment.mjs";
import "./progress.mjs";
import "./adjust.mjs";
import "./reports.mjs";
import "./field.mjs";
import "./postings.mjs";
import "./aged.mjs";
import "./reconcile.mjs";
import "./cabinet.mjs";
import "./general.mjs";
import "./matching.mjs";
import "./statements.mjs";
import "./fec.mjs";
import "./paiements_ttc.mjs";
import "./assets.mjs";
import "./carry.mjs";
import "./vat_control.mjs";
import "./closing.mjs";
import "./cutoff.mjs";
import "./entetes.mjs";
import "./papier.mjs";
import "./versions.mjs";
import "./suivi.mjs";
import "./textes.mjs";
import "./acomptes_attente.mjs";
import "./moins_facture.mjs";
import "./variantes.mjs";
import "./invoice_batch.mjs";
import "./revision.mjs";
import "./reuse.mjs";
import "./follow_up.mjs";
import "./choices.mjs";
import "./collection.mjs";
import "./situation-lines.mjs";
import "./addenda.mjs";
import "./statement-market.mjs";
import "./reductions.mjs";
import "./allowance-cap.mjs";
import "./allowance-net.mjs";
import "./quote-allowances.mjs";
import "./reduction_source.mjs";
import "./post-replacement.mjs";
import "./markets.mjs";
import "./market-storage.mjs";
import "./quote-pricing.mjs";
import "./progress-rust.mjs";
import "./financial-parity.mjs";

test("CHA-002 · coût du pointage arrondi par intervention sans heures décimales", () => {
  const { labour_cost } = instance.exports;
  assert.equal(labour_cost(420, 2000n), 14000n);
  assert.equal(labour_cost(30, 101n), 51n);
  assert.equal(labour_cost(1, 2000n), 33n);
  assert.equal(labour_cost(1440, MAX), MAX * 24n);
  assert.equal(labour_cost(1441, 1n), -1n);
  assert.equal(labour_cost(0, 1n), -1n);
  assert.equal(labour_cost(15, -1n), -1n);
  assert.equal(labour_cost(60, MAX + 1n), -1n);
});
