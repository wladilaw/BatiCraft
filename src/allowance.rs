//! MV-002. Moins-value à la dernière situation, sans mutation du marché.
//! Tous les montants sont en centimes et les taux en points de base.
use crate::billing::{self, BillingError, MAX_SAFE_INTEGER};
use crate::{SCALE, france, rounded};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AllowanceError {
    InvalidBalance,
    InvalidVat,
    ExceedsBucket,
    Billing(BillingError),
}

impl std::fmt::Display for AllowanceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidBalance => f.write_str("bases HT et TVA restantes incohérentes"),
            Self::InvalidVat => f.write_str("taux de TVA hors limites"),
            Self::ExceedsBucket => f.write_str("déduction hors limites au taux choisi"),
            Self::Billing(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for AllowanceError {}

impl From<BillingError> for AllowanceError {
    fn from(error: BillingError) -> Self {
        Self::Billing(error)
    }
}

/// HT du marché révisé au taux choisi, HT non facturé à ce taux, puis
/// soldes tous taux confondus. L'acompte est le reliquat encore à imputer.
#[derive(Debug, Clone, Copy)]
pub struct Balance {
    pub bucket_base: i64,
    pub bucket_left: i64,
    pub vat_bp: i64,
    pub net: i64,
    pub gross: i64,
    pub deposit: i64,
    pub retention_bp: i32,
    pub french: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Preview {
    pub net: i64,
    pub gross: i64,
    pub discount_gross: i64,
    pub held: i64,
    /// Peut être négatif pour expliquer un excédent avant validation.
    pub regular: i64,
}

fn cents(value: i64) -> Result<(), AllowanceError> {
    if (0..=MAX_SAFE_INTEGER).contains(&value) {
        Ok(())
    } else {
        Err(BillingError::InvalidAmount.into())
    }
}

/// Le prédicat doit décroître sur les retraits positifs. Zéro indique
/// qu'aucune moins-value positive ne passe le contrôle.
fn last_cent(
    limit: i64,
    fits: impl Fn(i64) -> Result<bool, AllowanceError>,
) -> Result<i64, AllowanceError> {
    let (mut low, mut high) = (0, limit);
    while low < high {
        let middle = low + (high - low + 1) / 2;
        if fits(middle)? {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    Ok(low)
}

impl Balance {
    fn validate(self) -> Result<(), AllowanceError> {
        for amount in [
            self.bucket_base,
            self.bucket_left,
            self.net,
            self.gross,
            self.deposit,
        ] {
            cents(amount)?;
        }
        if !(0..=10_000).contains(&self.vat_bp) {
            return Err(AllowanceError::InvalidVat);
        }
        if !(0..=if self.french { 500 } else { 10_000 }).contains(&self.retention_bp) {
            return Err(BillingError::InvalidRetentionRate.into());
        }
        if self.bucket_left > self.bucket_base
            || self.bucket_left > self.net
            || self.gross < self.net
        {
            return Err(AllowanceError::InvalidBalance);
        }
        // Les autres taux ne peuvent porter de TVA négative ou supérieure
        // à leur HT. S'il ne reste qu'un taux, sa TVA doit être exacte.
        let other_net = self.net - self.bucket_left;
        let other_gross = self.gross - self.discount(self.bucket_left)?;
        if !(other_net..=2 * other_net).contains(&other_gross) {
            return Err(AllowanceError::InvalidBalance);
        }
        Ok(())
    }

    // Différence entre les TVA cumulées. Arrondir la TVA de la seule
    // déduction oublierait le centime déjà facturé sur une autre période.
    fn discount(self, amount: i64) -> Result<i64, AllowanceError> {
        let vat = |base: i64| {
            rounded(base as u128 * self.vat_bp as u128, u128::from(SCALE))
                .map(|n| n as i64)
                .map_err(|_| AllowanceError::InvalidBalance)
        };
        // Après validation, la TVA est au plus égale au HT. Chacun des
        // termes est borné par 2^53 - 1, même près des limites de l'ABI.
        Ok(amount + vat(self.bucket_base)? - vat(self.bucket_base - amount)?)
    }

    fn simulate(self, amount: i64) -> Result<Preview, AllowanceError> {
        let discount_gross = self.discount(amount)?;
        let gross = self.gross - discount_gross;
        let mut held = 0;
        if self.retention_bp > 0 && gross > 0 {
            held = billing::retention(gross, self.retention_bp)?;
            if self.french {
                held =
                    held.min(france::retention_limit(gross).ok_or(AllowanceError::InvalidBalance)?);
            }
        }
        Ok(Preview {
            net: self.net - amount,
            gross,
            discount_gross,
            held,
            regular: gross - self.deposit - held,
        })
    }

    /// Simule aussi les déductions qui laisseraient un excédent d'acompte.
    pub fn preview(self, amount: i64) -> Result<Preview, AllowanceError> {
        self.validate()?;
        if !(0..=self.bucket_left).contains(&amount) {
            return Err(AllowanceError::ExceedsBucket);
        }
        self.simulate(amount)
    }

    /// Conversion seule, sans contrainte d'échéancier ni d'acompte.
    pub fn from_gross(self, target: i64) -> Result<i64, AllowanceError> {
        self.validate()?;
        cents(target)?;
        last_cent(self.bucket_left, |amount| {
            Ok(self.discount(amount)? <= target)
        })
    }

    /// Plus grand retrait HT gardant au moins le net ordinaire visé.
    /// La facture reste positive et chaque échéance non nulle vaut au
    /// moins un centime. Un net ordinaire exactement nul reste possible.
    pub fn maximum(self, ceiling: i64, target: i64, count: i32) -> Result<i64, AllowanceError> {
        self.validate()?;
        cents(ceiling)?;
        cents(target)?;
        if !(1..=12).contains(&count) {
            return Err(BillingError::InvalidSchedule.into());
        }
        let limit = ceiling.min(self.bucket_left).min(self.net - 1);
        let find = |floor| {
            last_cent(limit, |amount| {
                let p = self.simulate(amount)?;
                Ok(p.regular >= floor && (self.retention_bp == 0 || p.held > 0))
            })
        };
        let minimum = i64::from(count);
        if target > 0 {
            return find(target.max(minimum));
        }
        // Un seul intervalle pour la recherche dichotomique : vérifier
        // d'abord si on peut solder, puis exclure les petits restes.
        let candidate = find(0)?;
        if candidate > 0 && (1..minimum).contains(&self.simulate(candidate)?.regular) {
            return find(minimum);
        }
        Ok(candidate)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WALL: Balance = Balance {
        bucket_base: 100_000,
        bucket_left: 60_000,
        vat_bp: 2_000,
        net: 60_000,
        gross: 72_000,
        deposit: 64_800,
        retention_bp: 0,
        french: false,
    };

    #[test]
    fn cumulative_vat_and_unreachable_targets() {
        // Arrondi du cumul : 999,97 € de base donnent 199,99 € de TVA.
        assert_eq!(WALL.preview(3).unwrap().discount_gross, 4);
        assert_eq!(WALL.from_gross(3), Ok(2));
        assert_eq!(WALL.maximum(WALL.net, 7_197, 1), Ok(2));
        assert_eq!(WALL.preview(2).unwrap().regular, 7_198);
        assert_eq!(WALL.maximum(WALL.net, 7_201, 1), Ok(0));
        assert_eq!(WALL.maximum(WALL.net, 3_600, 1), Ok(3_000));
        // Le signe reste significatif en cas d'acompte excédentaire.
        assert_eq!(WALL.preview(6_001).unwrap().regular, -1);
    }

    #[test]
    fn zero_regular_balance_and_installment_gap() {
        assert_eq!(WALL.maximum(WALL.net, 0, 12), Ok(6_000));
        assert_eq!(WALL.maximum(5_999, 0, 12), Ok(5_990));
        assert_eq!(WALL.maximum(WALL.net, 1, 12), Ok(5_990));
        let retained = Balance {
            retention_bp: 500,
            ..WALL
        };
        assert_eq!(retained.maximum(WALL.net, 0, 2), Ok(3_156));
        let p = retained.preview(3_156).unwrap();
        assert_eq!((p.held, p.regular), (3_411, 2));
        let french = Balance {
            french: true,
            ..retained
        };
        assert_eq!(french.preview(1).unwrap().held, 3_599);
        assert_eq!(retained.preview(1).unwrap().held, 3_600);
    }

    #[test]
    fn mixed_rates_and_safe_integer_bounds() {
        let x = Balance {
            net: 85_000,
            gross: 99_500,
            deposit: 0,
            ..WALL
        };
        assert_eq!(x.maximum(x.net, 0, 1), Ok(60_000));
        assert_eq!(x.preview(60_000).unwrap().gross, 27_500);
        let max = MAX_SAFE_INTEGER;
        let high = Balance {
            bucket_base: max,
            bucket_left: max / 2,
            net: max / 2,
            gross: max - 1,
            vat_bp: 10_000,
            deposit: 0,
            ..WALL
        };
        assert_eq!(high.maximum(max, 1, 1), Ok(max / 2 - 1));
        assert_eq!(high.from_gross(max), Ok(max / 2));
        assert_eq!(high.preview(max / 2 - 1).unwrap().regular, 2);
    }

    #[test]
    fn invalid_inputs_never_yield_partial_results() {
        for amount in [-1, MAX_SAFE_INTEGER + 1, i64::MAX] {
            assert!(WALL.from_gross(amount).is_err());
            assert!(WALL.maximum(amount, 0, 1).is_err());
            assert!(WALL.maximum(10, amount, 1).is_err());
            assert!(
                Balance {
                    deposit: amount,
                    ..WALL
                }
                .preview(0)
                .is_err()
            );
        }
        for count in [0, 13] {
            assert!(WALL.maximum(10, 0, count).is_err());
        }
        assert_eq!(WALL.preview(60_001), Err(AllowanceError::ExceedsBucket));
        for bad in [
            Balance {
                gross: 71_999,
                ..WALL
            },
            Balance {
                gross: 72_001,
                ..WALL
            },
            Balance { vat_bp: -1, ..WALL },
            Balance {
                vat_bp: 10_001,
                ..WALL
            },
            Balance {
                bucket_base: 59_999,
                ..WALL
            },
            Balance {
                retention_bp: 501,
                french: true,
                ..WALL
            },
        ] {
            assert!(bad.preview(0).is_err());
            assert!(bad.maximum(10, 0, 1).is_err());
        }
    }

    #[test]
    fn search_agrees_with_small_invoices_scanned_cent_by_cent() {
        for n in 1..=40 {
            for vat_bp in [0, 550, 2_000] {
                let ttc = |base: i64| base + (base * vat_bp + 5_000) / 10_000;
                let invoice = |amount| ttc(n + 11 - amount) - ttc(11);
                for (retention_bp, french) in
                    [(0, false), (500, true), (7_000, false), (10_000, false)]
                {
                    for deposit in [0, 7, 30] {
                        let balance = Balance {
                            bucket_base: n + 11,
                            bucket_left: n,
                            vat_bp,
                            net: n,
                            gross: invoice(0),
                            deposit,
                            retention_bp,
                            french,
                        };
                        for target in [0, 1, 7, 30] {
                            let expected = (1..n)
                                .rev()
                                .find(|&d| {
                                    let gross = invoice(d);
                                    let held = if french {
                                        gross / 20
                                    } else {
                                        (gross * i64::from(retention_bp) + 5_000) / 10_000
                                    };
                                    let due = gross - deposit - held;
                                    (retention_bp == 0 || held > 0)
                                        && due >= target
                                        && (due == 0 || due >= 3)
                                })
                                .unwrap_or(0);
                            assert_eq!(
                                balance.maximum(n, target, 3),
                                Ok(expected),
                                "{balance:?}, cible {target}"
                            );
                        }
                    }
                }
            }
        }
    }
}
