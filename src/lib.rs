//! Calcul de devis en centimes entiers, sans flottants.
//!
//! Convention du prototype : arrondi au centime le plus proche, demi-centime
//! vers le haut. Un arrondi après remise par ligne, puis un par taux de TVA
//! appliqué à la somme des montants HT nets correspondants.

pub mod allowance;
pub mod billing;
pub mod cutoff;
pub mod entry;
pub mod france;
pub mod inventory;
pub mod measure;
pub mod pricing;
pub mod progress;
pub mod sections;
pub mod study;

use std::{collections::BTreeMap, fmt};

const SCALE: u64 = 10_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuoteError {
    Empty,
    ZeroQuantity,
    InvalidDiscount,
    InvalidVat,
    InvalidDeduction,
    Overflow,
}

impl fmt::Display for QuoteError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Empty => "le devis ne contient aucune ligne",
            Self::ZeroQuantity => "la quantité doit être positive",
            Self::InvalidDiscount => "remise hors limites (0 à 10000)",
            Self::InvalidVat => "TVA hors limites (0 à 10000)",
            Self::InvalidDeduction => "moins-value hors limites pour ce taux de TVA",
            Self::Overflow => "montant trop élevé",
        })
    }
}

impl std::error::Error for QuoteError {}

#[derive(Debug, Clone, Copy)]
pub struct Line {
    pub quantity_milli: u64,
    pub unit_price_cents: u64,
    pub discount_bps: u64,
    pub vat_bps: u64,
}

fn rounded(numerator: u128, divisor: u128) -> Result<u64, QuoteError> {
    let cents = numerator / divisor + u128::from(numerator % divisor >= divisor / 2);
    u64::try_from(cents).map_err(|_| QuoteError::Overflow)
}

impl Line {
    pub fn net_cents(self) -> Result<u64, QuoteError> {
        if self.quantity_milli == 0 {
            return Err(QuoteError::ZeroQuantity);
        }
        let factor = SCALE
            .checked_sub(self.discount_bps)
            .ok_or(QuoteError::InvalidDiscount)?;
        let gross = u128::from(self.quantity_milli) * u128::from(self.unit_price_cents);
        let discounted = gross
            .checked_mul(u128::from(factor))
            .ok_or(QuoteError::Overflow)?;
        rounded(discounted, 1_000 * u128::from(SCALE))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Totals {
    pub net_cents: u64,
    pub vat_cents: u64,
    pub total_cents: u64,
}

#[derive(Debug, Default)]
pub struct Quote {
    net_by_vat: BTreeMap<u64, u64>,
}

impl Quote {
    /// Les lignes rejetées ne modifient pas le devis.
    pub fn add_line(&mut self, line: Line) -> Result<(), QuoteError> {
        if line.vat_bps > SCALE {
            return Err(QuoteError::InvalidVat);
        }
        let net = line.net_cents()?;
        let base = self.net_by_vat.entry(line.vat_bps).or_default();
        *base = base.checked_add(net).ok_or(QuoteError::Overflow)?;
        Ok(())
    }

    /// Déduit un montant HT de la seule base concernée, avant l’arrondi de TVA.
    /// Une erreur ne peut ni créer une base absente ni entamer les autres taux.
    pub fn deduct(&mut self, cents: u64, vat_bps: u64) -> Result<(), QuoteError> {
        if cents == 0 {
            return Err(QuoteError::InvalidDeduction);
        }
        let base = self
            .net_by_vat
            .get_mut(&vat_bps)
            .ok_or(QuoteError::InvalidDeduction)?;
        *base = base
            .checked_sub(cents)
            .ok_or(QuoteError::InvalidDeduction)?;
        Ok(())
    }

    pub fn totals(&self) -> Result<Totals, QuoteError> {
        if self.net_by_vat.is_empty() {
            return Err(QuoteError::Empty);
        }
        let mut net_cents = 0u64;
        let mut vat_cents = 0u64;
        for (&rate, &base) in &self.net_by_vat {
            let vat = rounded(u128::from(base) * u128::from(rate), u128::from(SCALE))?;
            net_cents = net_cents.checked_add(base).ok_or(QuoteError::Overflow)?;
            vat_cents = vat_cents.checked_add(vat).ok_or(QuoteError::Overflow)?;
        }
        let total_cents = net_cents
            .checked_add(vat_cents)
            .ok_or(QuoteError::Overflow)?;
        Ok(Totals {
            net_cents,
            vat_cents,
            total_cents,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(price: u64, vat: u64) -> Line {
        Line {
            quantity_milli: 1000,
            unit_price_cents: price,
            discount_bps: 0,
            vat_bps: vat,
        }
    }

    #[test]
    fn only_round_after_discount() {
        // 0,5 × 1 centime × 50 % = 0,25 centime, donc 0.
        let mut item = Line {
            quantity_milli: 500,
            discount_bps: 5000,
            ..line(1, 0)
        };
        assert_eq!(item.net_cents(), Ok(0));
        item.discount_bps = 0;
        assert_eq!(item.net_cents(), Ok(1));
        item.discount_bps = 10_000;
        assert_eq!(item.net_cents(), Ok(0));
    }

    #[test]
    fn vat_rounds_once_per_rate() {
        let mut quote = Quote::default();
        for item in [line(2, 2000), line(2, 2000), line(5, 1000)] {
            quote.add_line(item).unwrap();
        }
        // 4 × 20 % et 5 × 10 % donnent chacun 1 centime de TVA.
        assert_eq!(
            quote.totals(),
            Ok(Totals {
                net_cents: 9,
                vat_cents: 2,
                total_cents: 11
            })
        );
    }

    #[test]
    fn deductions_affect_only_the_selected_rate_before_rounding() {
        let mut quote = Quote::default();
        quote.add_line(line(6, 1000)).unwrap();
        quote.add_line(line(100, 2000)).unwrap();
        quote.deduct(2, 1000).unwrap();
        let totals = quote.totals().unwrap();
        assert_eq!(
            (totals.net_cents, totals.vat_cents, totals.total_cents),
            (104, 20, 124)
        );
        for (cents, rate) in [(0, 1000), (1, 550), (5, 1000), (u64::MAX, 2000)] {
            assert_eq!(quote.deduct(cents, rate), Err(QuoteError::InvalidDeduction));
            assert_eq!(quote.totals().unwrap(), totals);
        }
        quote.deduct(4, 1000).unwrap();
        assert_eq!(quote.totals().unwrap().total_cents, 120);
    }

    #[test]
    fn invalid_lines_leave_quote_empty() {
        let mut quote = Quote::default();
        let base = line(12, 550);
        assert_eq!(
            quote.add_line(Line {
                quantity_milli: 0,
                ..base
            }),
            Err(QuoteError::ZeroQuantity)
        );
        assert_eq!(
            quote.add_line(Line {
                discount_bps: 10_001,
                ..base
            }),
            Err(QuoteError::InvalidDiscount)
        );
        assert_eq!(
            quote.add_line(line(12, 10_001)),
            Err(QuoteError::InvalidVat)
        );
        assert_eq!(quote.totals(), Err(QuoteError::Empty));
    }

    #[test]
    fn reject_overflows_at_each_stage() {
        let mut quote = Quote::default();
        let max = line(u64::MAX, 0);
        assert_eq!(
            quote.add_line(Line {
                quantity_milli: u64::MAX,
                ..max
            }),
            Err(QuoteError::Overflow)
        );
        quote.add_line(max).unwrap();
        assert_eq!(quote.add_line(line(1, 0)), Err(QuoteError::Overflow));
        assert_eq!(quote.totals().unwrap().total_cents, u64::MAX);
        quote.add_line(line(1, 550)).unwrap();
        assert_eq!(quote.totals(), Err(QuoteError::Overflow));
        let mut taxed = Quote::default();
        taxed.add_line(line(u64::MAX, 2000)).unwrap();
        assert_eq!(taxed.totals(), Err(QuoteError::Overflow));
    }
}
