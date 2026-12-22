//! ABI WebAssembly. Les i64 traversent la frontière JS en BigInt, les i32 en
//! Number. Deux devis indépendants, prestations retenues (0) et options (1).

use baticraft::measure::{wall_area, Opening};
use baticraft::{Line, Quote, QuoteError};
use std::cell::RefCell;

const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;
const ERROR: i64 = -1;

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
