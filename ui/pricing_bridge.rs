//! PRX-002. Appels purs de l’étude de prix, sans mutation du devis courant.
use super::{output, valid, ERROR};
use baticraft::pricing::{minimum_price_cents, Goal};

/// Les coûts de ligne sont en centimes après multiplication par la quantité.
/// 0 = marge sur vente, 1 = coefficients, 2 = bénéfice sur coût.
#[no_mangle]
pub extern "C" fn quote_target(
    supplies: i64,
    labour: i64,
    fees: i64,
    mode: i32,
    a: i64,
    b: i64,
    c: i64,
) -> i64 {
    let costs = [supplies, labour, fees];
    if !costs.into_iter().chain([a, b, c]).all(valid) {
        return ERROR;
    }
    let goal = match mode {
        0 if b == 0 && c == 0 => Goal::Margin(a as u64),
        1 => Goal::Factors([a as u64, b as u64, c as u64]),
        2 if b == 0 && c == 0 => Goal::Markup(a as u64),
        _ => return ERROR,
    };
    let values = costs.map(|v| v as u64);
    goal.target_cents(values).map_or(ERROR, output)
}

#[no_mangle]
pub extern "C" fn quote_price(qty: i64, discount: i64, target: i64) -> i64 {
    if ![qty, discount, target].into_iter().all(valid) {
        return ERROR;
    }
    minimum_price_cents(qty as u64, discount as u64, target as u64).map_or(ERROR, output)
}
