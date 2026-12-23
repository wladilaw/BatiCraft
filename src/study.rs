//! Étude simplifiée. Les montants HT sont en centimes et les taux en points de base.
//! L’arrondi à chaque étape et le départage des restes sont propres au prototype.
use crate::{QuoteError, SCALE, rounded};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sale {
    Markup(u32),
    Fixed(u64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Price {
    pub cost: u64,
    pub sale: u64,
}

/// Coût d’une intervention sur une seule journée, arrondi une fois au centime.
/// Les minutes sont réelles, sans conversion intermédiaire en heures décimales.
pub fn intervention_cost(minutes: u16, hourly_cents: u64) -> Option<u64> {
    if !(1..=1440).contains(&minutes) {
        return None;
    }
    rounded(u128::from(minutes) * u128::from(hourly_cents), 60).ok()
}

fn increase(base: u64, rate: u32) -> Result<u64, QuoteError> {
    rounded(
        u128::from(base) * u128::from(SCALE + u64::from(rate)),
        SCALE.into(),
    )
}

impl Price {
    pub fn from_outlay(outlay: u64, overhead_bps: u32, rule: Sale) -> Result<Self, QuoteError> {
        let cost = increase(outlay, overhead_bps)?;
        let sale = match rule {
            Sale::Fixed(value) => value,
            Sale::Markup(rate) => increase(cost, rate)?,
        };
        Ok(Self { cost, sale })
    }

    pub fn profit(self) -> i128 {
        i128::from(self.sale) - i128::from(self.cost)
    }

    fn ratio(self, base: u64) -> Option<i128> {
        if base == 0 {
            return None;
        }
        let scaled = self.profit() * i128::from(SCALE);
        let divisor = i128::from(base);
        Some(scaled.signum() * ((scaled.abs() + divisor / 2) / divisor))
    }

    pub fn margin_bps(self) -> Option<i128> {
        self.ratio(self.sale)
    }
    pub fn markup_bps(self) -> Option<i128> {
        self.ratio(self.cost)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StudyError {
    NoEligibleCost,
    AboveContract,
    DecreasingProgress,
    ZeroContractQuantity,
}

/// Poids = déboursés totaux des catégories éligibles (ou parts relatives).
/// None exclut une catégorie figée. Les parts sont des montants de catégorie.
/// Répartit les centimes restants par reste décroissant puis ordre d'entrée.
pub fn allocate(fees: u64, weights: &[Option<u64>]) -> Result<Vec<u64>, StudyError> {
    let mut shares = vec![0; weights.len()];
    if fees == 0 {
        return Ok(shares);
    }
    let total: u128 = weights.iter().flatten().map(|&x| u128::from(x)).sum();
    if total == 0 {
        return Err(StudyError::NoEligibleCost);
    }
    let mut order = Vec::new();
    let mut remaining = fees;
    for (i, weight) in weights.iter().enumerate() {
        let w = weight.unwrap_or_default();
        if w == 0 {
            continue;
        }
        let value = u128::from(w) * u128::from(fees);
        // Une part est bornée par le montant à répartir.
        shares[i] = (value / total) as u64;
        remaining -= shares[i];
        order.push((std::cmp::Reverse(value % total), i));
    }
    order.sort_unstable();
    for (_, i) in order.into_iter().take(remaining as usize) {
        shares[i] += 1;
    }
    Ok(shares)
}

/// Une seule ligne de marché sans avenants, retenues, remises ni TVA.
/// Les quantités utilisent la même unité pour le contrat et les deux cumuls.
/// Pour une saisie en pourcentage, employer 10 000 comme quantité de référence.
pub fn period_net(
    contract_cents: u64,
    quantity: u64,
    previous: u64,
    current: u64,
) -> Result<u64, StudyError> {
    if quantity == 0 {
        return Err(StudyError::ZeroContractQuantity);
    }
    if current > quantity || previous > quantity {
        return Err(StudyError::AboveContract);
    }
    if current < previous {
        return Err(StudyError::DecreasingProgress);
    }
    let cumulative = |done: u64| {
        let base = u128::from(quantity);
        let value = u128::from(contract_cents) * u128::from(done);
        // done <= quantity, le résultat ne peut dépasser le contrat.
        ((value + base / 2) / base) as u64
    };
    Ok(cumulative(current) - cumulative(previous))
}
