//! Soldes et règlements du prototype. Les montants sont en centimes et restent
//! dans la plage d'entiers exacts commune à Rust et à l'interface JavaScript.

use crate::study::period_net;
use std::fmt;

pub const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BillingError {
    InvalidAmount,
    ZeroInvoice,
    Overpayment,
    InvalidSchedule,
    InvalidProrata,
    InvalidRetentionRate,
}

impl fmt::Display for BillingError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::InvalidAmount => "montant négatif ou trop élevé",
            Self::ZeroInvoice => "le total de la facture doit être positif",
            Self::Overpayment => "les versements dépassent le total de la facture",
            Self::InvalidSchedule => "nombre, rang ou montant des échéances invalide",
            Self::InvalidRetentionRate => "taux de retenue hors de la plage de 0 à 100 %",
            Self::InvalidProrata => "base, montant à répartir ou cumuls invalides",
        })
    }
}

impl std::error::Error for BillingError {}

fn cents(value: i64) -> Result<u64, BillingError> {
    if (0..=MAX_SAFE_INTEGER).contains(&value) {
        Ok(value as u64)
    } else {
        Err(BillingError::InvalidAmount)
    }
}

/// Reste à payer sur le TTC. Les règlements hors acompte ne doivent
/// pas inclure une seconde fois l'acompte.
pub fn invoice_due(gross: i64, deposit: i64, paid: i64) -> Result<i64, BillingError> {
    let (gross, deposit, paid) = (cents(gross)?, cents(deposit)?, cents(paid)?);
    if gross == 0 {
        return Err(BillingError::ZeroInvoice);
    }
    gross
        .checked_sub(deposit)
        .and_then(|due| due.checked_sub(paid))
        .map(|due| due as i64)
        .ok_or(BillingError::Overpayment)
}

/// Retenue de garantie sur le TTC de la facture avant déduction des acomptes.
/// Le taux est en points de base. La plage technique de 0 à 100 % ne
/// présume pas du taux autorisé pour un marché donné.
pub fn retention(gross: i64, bp: i32) -> Result<i64, BillingError> {
    let gross = cents(gross)?;
    if gross == 0 {
        return Err(BillingError::ZeroInvoice);
    }
    let rate = u64::try_from(bp).map_err(|_| BillingError::InvalidRetentionRate)?;
    // Un seul arrondi du cumul au centime, demi-centime vers le haut.
    period_net(gross, crate::SCALE, 0, rate)
        .map(|amount| amount as i64)
        .map_err(|_| BillingError::InvalidRetentionRate)
}

/// De 1 à 12 échéances positives, numérotées à partir de zéro.
/// Convention du prototype : tout le reliquat est porté sur la dernière.
pub fn installment(total: i64, count: i32, index: i32) -> Result<i64, BillingError> {
    cents(total)?;
    if !(1..=12).contains(&count) || !(0..count).contains(&index) || total < i64::from(count) {
        return Err(BillingError::InvalidSchedule);
    }
    let divisor = i64::from(count);
    let remainder = if index == count - 1 {
        total % divisor
    } else {
        0
    };
    Ok(total / divisor + remainder)
}

/// Montant imputable à une facture. L'appelant retire cette part du paiement
/// avant de passer à la facture suivante, dans l'ordre choisi.
pub fn allocation(remaining_payment: i64, due: i64) -> Result<i64, BillingError> {
    Ok(cents(remaining_payment)?.min(cents(due)?) as i64)
}

/// Ventile un montant entre bases cumulées, dans un ordre fixe des taux.
/// La différence des cumuls arrondis (demi-centime vers le haut) conserve
/// la somme exacte sur une série de tranches contiguës couvrant la base.
pub fn prorata(amount: i64, before: i64, after: i64, base: i64) -> Result<i64, BillingError> {
    let (amount, base) = (cents(amount)?, cents(base)?);
    if amount > base {
        return Err(BillingError::InvalidProrata);
    }
    period_net(amount, base, cents(before)?, cents(after)?)
        .map(|part| part as i64)
        .map_err(|_| BillingError::InvalidProrata)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_cent_is_neither_lost_nor_forgiven() {
        assert_eq!(invoice_due(10_000, 0, 9_999), Ok(1));
        assert_eq!(
            invoice_due(10_000, 1, 10_000),
            Err(BillingError::Overpayment)
        );
        assert_eq!(allocation(1, 0), Ok(0));
        assert_eq!(allocation(1, 50), Ok(1));
    }

    #[test]
    fn final_installment_absorbs_all_residual_cents() {
        for count in 1..=12 {
            for total in [i64::from(count), 131, MAX_SAFE_INTEGER] {
                let amounts: Vec<_> = (0..count)
                    .map(|i| installment(total, count, i).unwrap())
                    .collect();
                assert!(amounts.iter().all(|&x| x > 0));
                assert_eq!(amounts.iter().sum::<i64>(), total);
                assert_eq!(
                    amounts.last().copied(),
                    Some(total / i64::from(count) + total % i64::from(count))
                );
            }
        }
    }

    #[test]
    fn cumulative_rounding_conserves_each_cent() {
        assert_eq!(prorata(1, 0, 1, 2), Ok(1));
        assert_eq!(prorata(1, 1, 2, 2), Ok(0));
        assert_eq!(prorata(1, 0, 1, 3), Ok(0));
        for base in 1..=24 {
            for amount in 0..=base {
                let sum: i64 = (0..base)
                    .map(|i| prorata(amount, i, i + 1, base).unwrap())
                    .sum();
                assert_eq!(sum, amount);
            }
        }
    }
}
