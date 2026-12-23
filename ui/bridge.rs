//! ABI WebAssembly. Les i64 traversent la frontière JS en BigInt, les i32 en
//! Number. Deux devis indépendants, prestations retenues (0) et options (1).

mod pricing_bridge;
mod progress_bridge;

use baticraft::billing::{self, MAX_SAFE_INTEGER};
use baticraft::france;
use baticraft::inventory::{self, Balance};
use baticraft::measure::{wall_area, Opening};
use baticraft::study::{intervention_cost, Price};
use baticraft::{Line, Quote, QuoteError};
use std::cell::RefCell;

const ERROR: i64 = -1;

#[no_mangle]
pub extern "C" fn entry_rate(qty: i64, previous: i32, input: i64, mode: i32) -> i32 {
    baticraft::entry::rate(qty, previous, input, mode).unwrap_or(-1)
}

#[no_mangle]
pub extern "C" fn stock_math(op: i32, a: i64, b: i64, c: i64) -> i64 {
    match op {
        0 => inventory::line(a, b),
        1 => inventory::quantity(a, b),
        2 => inventory::packs(a, b),
        3 => inventory::shortage(a, b, c),
        4 => Balance { qty: a, value: b }.average(),
        _ => None,
    }
    .unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn stock_change(qty: i64, value: i64, delta: i64, incoming: i64) -> i64 {
    Balance { qty, value }
        .movement(delta, incoming)
        .map_or(ERROR, |after| after.value)
}

#[no_mangle]
pub extern "C" fn stock_return(qty: i64, value: i64, units: i64, document_value: i64) -> i64 {
    Balance { qty, value }
        .returned(units, document_value)
        .map_or(ERROR, |after| after.value)
}

thread_local! {
    static QUOTES: RefCell<[Quote; 2]> = RefCell::default();
}

fn valid(value: i64) -> bool {
    (0..=MAX_SAFE_INTEGER).contains(&value)
}

fn output(value: u64) -> i64 {
    if value <= MAX_SAFE_INTEGER as u64 {
        value as i64
    } else {
        ERROR
    }
}

// Maximum 24 fois le tarif horaire. Le résultat transite en BigInt de bout en bout.
#[no_mangle]
pub extern "C" fn labour_cost(minutes: i32, hourly_cents: i64) -> i64 {
    if !valid(hourly_cents) {
        return ERROR;
    }
    u16::try_from(minutes)
        .ok()
        .and_then(|m| intervention_cost(m, hourly_cents as u64))
        .and_then(|total| i64::try_from(total).ok())
        .unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn reset() {
    QUOTES.with(|quotes| *quotes.borrow_mut() = Default::default());
}

#[no_mangle]
pub extern "C" fn add(
    qty_milli: i64,
    unit_cents: i64,
    discount_bps: i64,
    vat_bps: i64,
    optional: i32,
) -> i64 {
    if ![qty_milli, unit_cents, discount_bps, vat_bps]
        .into_iter()
        .all(valid)
    {
        return ERROR;
    }
    let line = Line {
        quantity_milli: qty_milli as u64,
        unit_price_cents: unit_cents as u64,
        discount_bps: discount_bps as u64,
        vat_bps: vat_bps as u64,
    };
    // Évaluer la ligne avant tout changement. Ne jamais arrondir la TVA
    // du devis en additionnant les TVA calculées ligne par ligne.
    let mut single = Quote::default();
    let Ok(totals) = single.add_line(line).and_then(|_| single.totals()) else {
        return ERROR;
    };
    let net = output(totals.net_cents);
    if net == ERROR {
        return ERROR;
    }
    QUOTES.with(|quotes| {
        let mut quotes = quotes.borrow_mut();
        match quotes.get_mut(optional as usize) {
            Some(quote) => quote.add_line(line).map_or(ERROR, |_| net),
            None => ERROR,
        }
    })
}

// Le chiffrage d’une variante ne modifie aucun des deux paniers.
#[no_mangle]
pub extern "C" fn variant_net(qty: i64, price: i64, discount: i64) -> i64 {
    if ![qty, price, discount].into_iter().all(valid) {
        return ERROR;
    }
    Line {
        quantity_milli: qty as u64,
        unit_price_cents: price as u64,
        discount_bps: discount as u64,
        vat_bps: 0,
    }
    .net_cents()
    .map_or(ERROR, output)
}

#[no_mangle]
pub extern "C" fn deduct(amount: i64, vat: i64) -> i64 {
    if !valid(amount) || !valid(vat) {
        return ERROR;
    }
    QUOTES.with(|quotes| {
        quotes.borrow_mut()[0]
            .deduct(amount as u64, vat as u64)
            .map_or(ERROR, |_| 0)
    })
}

#[no_mangle]
pub extern "C" fn total(optional: i32, field: i32) -> i64 {
    QUOTES.with(|quotes| {
        let quotes = quotes.borrow();
        let Some(quote) = quotes.get(optional as usize) else {
            return ERROR;
        };
        match (field, quote.totals()) {
            (0..=2, Err(QuoteError::Empty)) => 0,
            (0, Ok(t)) => output(t.net_cents),
            (1, Ok(t)) => output(t.vat_cents),
            (2, Ok(t)) => output(t.total_cents),
            _ => ERROR,
        }
    })
}

#[no_mangle]
pub extern "C" fn wall(wmm: i64, hmm: i64, opening_wmm: i64, opening_hmm: i64) -> i64 {
    if ![wmm, hmm, opening_wmm, opening_hmm].into_iter().all(valid) {
        return ERROR;
    }
    let opening = ((opening_wmm, opening_hmm) != (0, 0)).then_some(Opening {
        x_mm: 0,
        y_mm: 0,
        width_mm: opening_wmm as u64,
        height_mm: opening_hmm as u64,
    });
    wall_area(wmm as u64, hmm as u64, opening.as_slice())
        .map_or(ERROR, |area| output(area.quantity_milli))
}

/// 0 fournitures, 1 pose, 2 frais, 3 prix de revient (somme des arrondis).
/// Les montants en entrée sont unitaires, les résultats portent sur la ligne.
#[no_mangle]
pub extern "C" fn cost_line(
    qty_milli: i64,
    supplies_cents: i64,
    labour_cents: i64,
    fees_cents: i64,
    field: i32,
) -> i64 {
    let prices = [supplies_cents, labour_cents, fees_cents];
    if !valid(qty_milli) || !prices.into_iter().all(valid) {
        return ERROR;
    }
    let selected = match field {
        0..=2 => std::slice::from_ref(&prices[field as usize]),
        3 => &prices[..],
        _ => return ERROR,
    };
    // Le moteur arrondit chaque poste indépendamment avant de les additionner.
    let mut costs = Quote::default();
    for &price in selected {
        let line = Line {
            quantity_milli: qty_milli as u64,
            unit_price_cents: price as u64,
            discount_bps: 0,
            vat_bps: 0,
        };
        if costs.add_line(line).is_err() {
            return ERROR;
        }
    }
    costs.totals().map_or(ERROR, |t| output(t.net_cents))
}

/// Résultat signé en points de base. -1 est valable, i64::MIN signale une erreur.
#[no_mangle]
pub extern "C" fn ratio(cost_cents: i64, net_cents: i64, field: i32) -> i64 {
    if !valid(cost_cents) || !valid(net_cents) {
        return i64::MIN;
    }
    let price = Price {
        cost: cost_cents as u64,
        sale: net_cents as u64,
    };
    let bps = match field {
        0 => price.margin_bps(),
        1 => price.markup_bps(),
        _ => None,
    };
    let limit = i128::from(MAX_SAFE_INTEGER);
    match bps {
        Some(value) if (-limit..=limit).contains(&value) => value as i64,
        _ => i64::MIN,
    }
}

/// MV-002. Appel pur, sans toucher aux paniers. Une simulation peut
/// révéler un excédent de 1 centime. Seul i64::MIN indique une erreur.
/// 0 à 5 : aperçu pour un retrait HT, 6 : conversion d'un retrait TTC,
/// 7 : maximum HT sous plafond avec un net ordinaire minimum.
#[no_mangle]
pub extern "C" fn allowance(
    field: i32,
    bucket_base: i64,
    bucket_left: i64,
    vat_bp: i64,
    net: i64,
    gross: i64,
    deposit: i64,
    retention_bp: i32,
    french: i32,
    count: i32,
    ceiling: i64,
    value: i64,
) -> i64 {
    if !matches!(french, 0 | 1) || !(1..=12).contains(&count) || !valid(ceiling) {
        return i64::MIN;
    }
    let balance = baticraft::allowance::Balance {
        bucket_base,
        bucket_left,
        vat_bp,
        net,
        gross,
        deposit,
        retention_bp,
        french: french == 1,
    };
    match field {
        0..=5 => balance.preview(value).map(|p| match field {
            0 => p.net,
            1 => p.gross - p.net,
            2 => p.gross,
            3 => p.discount_gross,
            4 => p.held,
            _ => p.regular,
        }),
        6 => balance.from_gross(value),
        7 => balance.maximum(ceiling, value, count),
        _ => return i64::MIN,
    }
    .unwrap_or(i64::MIN)
}

#[no_mangle]
pub extern "C" fn invoice_due(gross: i64, deposit: i64, paid: i64) -> i64 {
    billing::invoice_due(gross, deposit, paid).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn installment(total: i64, count: i32, index: i32) -> i64 {
    billing::installment(total, count, index).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn allocation(remaining_payment: i64, due: i64) -> i64 {
    billing::allocation(remaining_payment, due).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn deferred(amount: i64, start: i32, end: i32, cutoff: i32) -> i64 {
    baticraft::cutoff::deferred(amount, start, end, cutoff).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn prorata(amount: i64, before: i64, after: i64, base: i64) -> i64 {
    billing::prorata(amount, before, after, base).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn retention(gross: i64, bp: i32) -> i64 {
    billing::retention(gross, bp).unwrap_or(ERROR)
}

#[no_mangle]
pub extern "C" fn payment_deadline(issue: i32, performed: i32, mode: i32) -> i32 {
    france::payment_deadline(issue, performed, mode).unwrap_or(-1)
}

#[no_mangle]
pub extern "C" fn retention_release(reception: i32) -> i32 {
    france::retention_release(reception).unwrap_or(-1)
}

#[no_mangle]
pub extern "C" fn retention_limit(ttc: i64) -> i64 {
    france::retention_limit(ttc).unwrap_or(ERROR)
}

/// Calendrier consommateur. Une date absente, invalide ou hors limites donne 0.
#[no_mangle]
pub extern "C" fn consumer_deadline(conclusion: i32) -> i32 {
    france::consumer_deadline(conclusion).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn consumer_payment(conclusion: i32) -> i32 {
    france::consumer_payment(conclusion).unwrap_or(0)
}
