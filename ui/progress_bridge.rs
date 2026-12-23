//! Tampon temporaire borné à une situation. Aucune adresse de la mémoire
//! WebAssembly n'est exposée. Un calcul refusé invalide le résultat précédent.
use baticraft::billing::BillingError;
use baticraft::progress::{self, Period, Row};
use std::cell::RefCell;

#[no_mangle]
pub extern "C" fn progress_at(amount: i64, bp: i32) -> i64 {
    progress::at(amount, bp).unwrap_or(i64::MIN)
}

#[no_mangle]
pub extern "C" fn progress_ratio(done: i64, total: i64) -> i32 {
    progress::ratio(done, total).unwrap_or(-1)
}

#[derive(Default)]
struct Buffer {
    rows: Vec<Row>,
    expected: usize,
    result: Option<Period>,
    failed: bool,
}

thread_local! {
    static STAGE: RefCell<Buffer> = RefCell::new(Buffer::default());
}

#[no_mangle]
pub extern "C" fn progress_begin(count: i32) -> i32 {
    STAGE.with(|stage| {
        let mut stage = stage.borrow_mut();
        stage.result = None;
        stage.rows.clear();
        // 1 500 postes, 30 déductions de devis et 50 avenants.
        stage.failed = !(0..=1580).contains(&count);
        if stage.failed {
            return -1;
        }
        stage.expected = count as usize;
        0
    })
}

#[no_mangle]
pub extern "C" fn progress_row(
    net: i64,
    share: i64,
    tax_bp: i32,
    deduction: i32,
    before: i32,
    after: i32,
) -> i32 {
    STAGE.with(|stage| {
        let mut stage = stage.borrow_mut();
        if stage.failed || stage.rows.len() >= stage.expected || !(0..=1).contains(&deduction) {
            stage.result = None;
            stage.failed = true;
            return -1;
        }
        stage.rows.push(Row {
            net,
            share,
            tax_bp,
            deduction: deduction == 1,
            before,
            after,
        });
        0
    })
}

#[no_mangle]
pub extern "C" fn progress_summary(previous: i32) -> i32 {
    STAGE.with(|stage| {
        let stage = stage.borrow();
        if stage.failed || stage.rows.len() != stage.expected {
            return -1;
        }
        match progress::summary(&stage.rows, previous) {
            Ok(bp) => bp,
            Err(BillingError::Overpayment) => -2,
            Err(BillingError::ZeroInvoice) => -3,
            _ => -1,
        }
    })
}

#[no_mangle]
pub extern "C" fn progress_period(from: i32, to: i32, anchor: i32, rate: i32, amount: i64) -> i32 {
    STAGE.with(|stage| {
        let mut stage = stage.borrow_mut();
        stage.result = None;
        if stage.failed || stage.rows.len() != stage.expected || anchor < -1 {
            return -1;
        }
        let adjustment = match (rate, amount) {
            (-1, 0) => None,
            (0..=10_000, 1..) => Some((rate, amount)),
            _ => return -1,
        };
        let start = (anchor != -1).then_some(anchor);
        match progress::period(&stage.rows, from, to, start, adjustment) {
            Ok(result) => {
                stage.result = Some(result);
                0
            }
            Err(BillingError::Overpayment) => -2,
            _ => -1,
        }
    })
}

#[no_mangle]
pub extern "C" fn progress_read(field: i32, key: i32) -> i64 {
    STAGE.with(|stage| {
        let stage = stage.borrow();
        let Some(result) = &stage.result else {
            return i64::MIN;
        };
        match field {
            0 => result.lines.get(key as usize).copied(),
            1 => result.taxes.get(&key).map(|tax| tax.net),
            2 => result.taxes.get(&key).map(|tax| tax.vat),
            _ => None,
        }
        .unwrap_or(i64::MIN)
    })
}
