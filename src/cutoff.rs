//! FIN-006 · Convention de travail pour une prestation linéaire en jours calendaires.
//! Le solde de la période est la différence avec la charge reportée, sans second arrondi.

use crate::billing::MAX_SAFE_INTEGER;
use crate::study::period_net;

/// Part de la charge HT couvrant les jours strictement postérieurs à la clôture.
/// Les deux bornes de service sont incluses. Les dates sont des jours UTC depuis 1970.
/// Le prorata s'applique à des jours et non à des centimes de chiffre d'affaires.
pub fn deferred(amount: i64, start: i32, end: i32, cutoff: i32) -> Option<i64> {
    if !(0..=MAX_SAFE_INTEGER).contains(&amount) || end < start {
        return None;
    }
    let end = i64::from(end);
    let span = end.checked_sub(i64::from(start))?.checked_add(1)?;
    let later = end.checked_sub(i64::from(cutoff))?.clamp(0, span);
    let cents = period_net(
        u64::try_from(amount).ok()?,
        u64::try_from(span).ok()?,
        0,
        u64::try_from(later).ok()?,
    )
    .ok()?;
    i64::try_from(cents).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inclusions_and_whole_future_periods() {
        assert_eq!(deferred(12_000, 10, 10, 9), Some(12_000));
        assert_eq!(deferred(12_000, 10, 10, 10), Some(0));
        assert_eq!(deferred(12_000, 10, 12, 10), Some(8_000));
        assert_eq!(deferred(12_000, 10, 12, 13), Some(0));
        assert_eq!(deferred(0, 10, 12, 11), Some(0));
    }

    #[test]
    fn round_the_deferred_part_once() {
        assert_eq!(deferred(1, -1, 0, -1), Some(1));
        assert_eq!(deferred(1, -1, 1, 0), Some(0));
        assert_eq!(deferred(10_000, -1, 1, -1), Some(6_667));
        assert_eq!(deferred(1_234, 0, 365, 181), Some(620));
    }

    #[test]
    fn reject_invalid_inputs_and_preserve_full_precision() {
        assert_eq!(deferred(-1, 0, 2, 1), None);
        assert_eq!(deferred(MAX_SAFE_INTEGER + 1, 0, 2, 1), None);
        assert_eq!(deferred(1, 3, 2, 1), None);
        assert_eq!(
            deferred(MAX_SAFE_INTEGER, i32::MIN, i32::MAX, -1),
            Some(1 << 52)
        );
        assert_eq!(
            deferred(MAX_SAFE_INTEGER, i32::MAX, i32::MAX, i32::MIN),
            Some(MAX_SAFE_INTEGER)
        );
    }

    #[test]
    fn deferred_share_never_grows_as_the_closing_date_moves_forward() {
        for amount in [1, 3, 199, 100_000, MAX_SAFE_INTEGER] {
            for length in 1..=31 {
                let mut last = amount;
                for cutoff in 0..=length {
                    let part = deferred(amount, 1, length, cutoff).unwrap();
                    assert!((0..=last).contains(&part));
                    last = part;
                }
                assert_eq!(last, 0);
            }
        }
    }
}
