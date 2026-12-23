//! PRX-002 / PRX-003. Chiffrage HT d'un poste de devis hors moins-values.
//! Le prix de revient de chaque catégorie inclut déjà la quantité et son
//! arrondi. On vise un minimum de vente, donc la cible est arrondie par excès.
use crate::{Line, QuoteError, SCALE};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Goal {
    /// Part du bénéfice dans la vente HT, en points de base.
    Margin(u64),
    /// Fournitures, pose et frais, avec quatre décimales (10 000 = 1).
    Factors([u64; 3]),
    /// Bénéfice rapporté au prix de revient, en points de base.
    Markup(u64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PricingError {
    NoCost,
    InvalidGoal,
    Overflow,
    Line(QuoteError),
}

impl Goal {
    /// Vente nette minimale du poste, en centimes après la remise de ligne.
    pub fn target_cents(self, costs: [u64; 3]) -> Result<u64, PricingError> {
        let total = costs
            .into_iter()
            .try_fold(0_u64, u64::checked_add)
            .ok_or(PricingError::Overflow)?;
        if total == 0 {
            return Err(PricingError::NoCost);
        }
        let base = u128::from(total);
        let scale = u128::from(SCALE);
        let target = match self {
            Self::Margin(bp) if bp < SCALE => (base * scale).div_ceil(u128::from(SCALE - bp)),
            Self::Markup(bp) => {
                let value = base
                    .checked_mul(scale + u128::from(bp))
                    .ok_or(PricingError::Overflow)?;
                value.div_ceil(scale)
            }
            Self::Factors(factors) if !factors.contains(&0) => {
                let mut value = 0_u128;
                for (cost, factor) in costs.into_iter().zip(factors) {
                    let part = u128::from(cost) * u128::from(factor);
                    value = value.checked_add(part).ok_or(PricingError::Overflow)?;
                }
                value.div_ceil(scale)
            }
            _ => return Err(PricingError::InvalidGoal),
        };
        target.try_into().map_err(|_| PricingError::Overflow)
    }
}

/// Plus petit prix unitaire au centime dont le montant de ligne arrondi
/// atteint la vente cible. Une remise intégrale ne peut couvrir un coût.
pub fn minimum_price_cents(
    quantity_milli: u64,
    discount_bps: u64,
    target_cents: u64,
) -> Result<u64, PricingError> {
    if quantity_milli == 0 {
        return Err(PricingError::Line(QuoteError::ZeroQuantity));
    }
    if discount_bps >= SCALE {
        return Err(PricingError::Line(QuoteError::InvalidDiscount));
    }
    if target_cents == 0 {
        return Err(PricingError::InvalidGoal);
    }
    // Line::net_cents arrondit les demi-centimes vers le haut.
    let scale = u128::from(SCALE) * 1_000;
    let threshold = u128::from(target_cents) * scale - scale / 2;
    let weight = u128::from(quantity_milli) * u128::from(SCALE - discount_bps);
    let cents = threshold.div_ceil(weight);
    let price = u64::try_from(cents).map_err(|_| PricingError::Overflow)?;
    let line = Line {
        quantity_milli,
        unit_price_cents: price,
        discount_bps,
        vat_bps: 0,
    };
    let net = line.net_cents().map_err(PricingError::Line)?;
    if net < target_cents {
        return Err(PricingError::Overflow);
    }
    Ok(price)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::study::Price;

    #[test]
    fn margin_and_markup_use_different_bases() {
        let costs = [5_000, 3_000, 2_000];
        assert_eq!(Goal::Margin(2_000).target_cents(costs), Ok(12_500));
        assert_eq!(Goal::Markup(2_500).target_cents(costs), Ok(12_500));
        assert_eq!(Goal::Markup(2_000).target_cents(costs), Ok(12_000));
        assert_eq!(Goal::Markup(10_000).target_cents(costs), Ok(20_000));
        let imposed = Price {
            cost: 12_000,
            sale: 11_500,
        };
        assert_eq!(imposed.profit(), -500);
        assert_eq!(imposed.margin_bps(), Some(-435));
        assert_eq!(imposed.markup_bps(), Some(-417));
    }

    #[test]
    fn coefficients_round_once_and_small_targets_round_up() {
        let goal = Goal::Factors([12_500, 15_000, 10_000]);
        assert_eq!(goal.target_cents([1, 1, 1]), Ok(4));
        assert_eq!(goal.target_cents([100, 200, 300]), Ok(725));
        assert_eq!(Goal::Margin(1).target_cents([1, 0, 0]), Ok(2));
        assert_eq!(Goal::Markup(1).target_cents([1, 0, 0]), Ok(2));
        assert_eq!(minimum_price_cents(500, 0, 1), Ok(1));
    }

    #[test]
    fn proposed_cent_is_the_first_covering_the_target() {
        for qty in [1, 501, 1_000, 3_125, 99_999] {
            for discount in [0, 1, 2_500, 9_999] {
                for target in 1..=250 {
                    let price = minimum_price_cents(qty, discount, target).unwrap();
                    let at = |unit_price_cents| {
                        Line {
                            quantity_milli: qty,
                            unit_price_cents,
                            discount_bps: discount,
                            vat_bps: 0,
                        }
                        .net_cents()
                        .unwrap()
                    };
                    assert!(at(price) >= target);
                    assert!(at(price - 1) < target);
                }
            }
        }
    }

    #[test]
    fn invalid_or_unrepresentable_price_fails_cleanly() {
        let costs = [1, 0, 0];
        let result = Goal::Margin(10_000).target_cents(costs);
        assert_eq!(result, Err(PricingError::InvalidGoal));
        assert!(Goal::Factors([0, 1, 1]).target_cents(costs).is_err());
        assert!(Goal::Markup(0).target_cents([0; 3]).is_err());
        assert!(Goal::Markup(0).target_cents([u64::MAX, 1, 1]).is_err());
        assert!(
            Goal::Markup(u64::MAX)
                .target_cents([u64::MAX, 0, 0])
                .is_err()
        );
        assert!(minimum_price_cents(0, 0, 1).is_err());
        assert!(minimum_price_cents(1, 10_000, 1).is_err());
        assert!(minimum_price_cents(1, 0, 0).is_err());
        assert!(minimum_price_cents(1, 9_999, u64::MAX).is_err());
    }
}
