//! FAC-011 / FAC-012. Convertir un relevé de travaux en taux cumulé.
//! Quantités en millièmes d'unité et pourcentages en points de base.
use crate::billing::MAX_SAFE_INTEGER;

/// 0 et 1 pour un pourcentage cumulé ou de période, 2 et 3 pour une
/// quantité cumulée ou de période. Le journal conserve les seuls cumuls.
pub fn rate(qty: i64, previous: i32, input: i64, mode: i32) -> Option<i32> {
    if !(0..=10_000).contains(&previous) || !(0..=MAX_SAFE_INTEGER).contains(&input) {
        return None;
    }
    if mode == 0 || mode == 1 {
        let start = if mode == 1 { i64::from(previous) } else { 0 };
        let next = i32::try_from(start + input).ok()?;
        return (previous..=10_000).contains(&next).then_some(next);
    }
    if !(2..=3).contains(&mode) || !(1..=MAX_SAFE_INTEGER).contains(&qty) {
        return None;
    }
    let qty = i128::from(qty);
    let used = (qty * i128::from(previous) + 5_000) / 10_000;
    let done = i128::from(input) + if mode == 3 { used } else { 0 };
    if done < used || done > qty {
        return None;
    }
    // Ressaisir la quantité affichée ne modifie pas une situation déjà
    // facturée, même si plusieurs taux ont la même quantité arrondie.
    if done == used {
        return Some(previous);
    }
    if done == qty {
        return Some(10_000);
    }
    let next = i32::try_from((done * 10_000 + qty / 2) / qty).ok()?;
    // Une quantité incomplète ne peut pas solder le poste par arrondi.
    let next = next.min(9_999);
    (next > previous).then_some(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readings_converge_to_the_same_cumulative_rate() {
        for (value, mode) in [(6500, 0), (1500, 1), (13_000, 2), (3000, 3)] {
            assert_eq!(rate(20_000, 5000, value, mode), Some(6500));
        }
        assert_eq!(rate(20_000, 5000, 10_000, 3), Some(10_000));
        assert_eq!(rate(20_000, 5000, 0, 3), Some(5000));
        assert_eq!(rate(20_000, 5000, 0, 1), Some(5000));
    }

    #[test]
    fn preserve_rounding_and_reject_input_outside_the_contract() {
        assert_eq!(rate(3, 3333, 1, 2), Some(3333));
        assert_eq!(rate(100_000, 1, 99_999, 2), Some(9999));
        assert_eq!(rate(100_000, 0, 1, 3), None);
        assert_eq!(rate(20_000, 5000, 4999, 0), None);
        assert_eq!(rate(20_000, 5000, 5001, 1), None);
        assert_eq!(rate(20_000, 5000, 9999, 2), None);
        assert_eq!(rate(20_000, 5000, 10_001, 3), None);
        assert_eq!(rate(0, 0, 0, 3), None);
        assert_eq!(rate(1, 0, 1, 4), None);
        assert_eq!(rate(1, 0, i64::MAX, 1), None);
    }
}
