//! Repères de paiement des marchés privés en France. Toutes les dates
//! sont civiles, au format AAAAMMJJ, sans conversion de fuseau horaire.

use crate::billing::MAX_SAFE_INTEGER;

#[derive(Clone, Copy)]
struct Date {
    year: i32,
    month: i32,
    day: i32,
}

impl Date {
    fn parse(value: i32) -> Option<Self> {
        let date = Self {
            year: value / 10_000,
            month: value / 100 % 100,
            day: value % 100,
        };
        // Même domaine que isDate dans le lecteur de dossiers.
        if !(1000..=9999).contains(&date.year) || !(1..=12).contains(&date.month) {
            return None;
        }
        (1..=date.last_day()).contains(&date.day).then_some(date)
    }

    fn last_day(self) -> i32 {
        match self.month {
            2 if self.year % 4 == 0 && (self.year % 100 != 0 || self.year % 400 == 0) => 29,
            2 => 28,
            4 | 6 | 9 | 11 => 30,
            _ => 31,
        }
    }

    fn end_of_month(self) -> Self {
        Self {
            day: self.last_day(),
            ..self
        }
    }

    fn plus_days(mut self, count: u8) -> Option<Self> {
        self.day += i32::from(count);
        while self.day > self.last_day() {
            self.day -= self.last_day();
            if self.month == 12 {
                if self.year == 9999 {
                    return None;
                }
                self.month = 1;
                self.year += 1;
            } else {
                self.month += 1;
            }
        }
        Some(self)
    }

    fn packed(self) -> i32 {
        self.year * 10_000 + self.month * 100 + self.day
    }
}

/// Code de commerce L. 441-10 I et CCH L. 124-2. Le mode 0 correspond au
/// délai supplétif, les autres aux plafonds convenus entre professionnels.
/// Hors factures périodiques, régimes particuliers et acomptes à la commande.
/// Les deux conventions de fin de mois sont décrites par la DGCCRF.
/// Une date antérieure à l'émission reste visible pour signaler le retard.
pub fn payment_deadline(issue: i32, performed: i32, mode: i32) -> Option<i32> {
    let issue = Date::parse(issue)?;
    let performed = if performed == 0 {
        None
    } else {
        Some(Date::parse(performed)?)
    };
    let due = match mode {
        0 => performed?.plus_days(30)?,
        1 => issue.plus_days(60)?,
        2 => issue.plus_days(45)?.end_of_month(),
        3 => issue.end_of_month().plus_days(45)?,
        _ => return None,
    };
    Some(due.packed())
}

/// Loi 71-584, article 2. Anniversaire de la réception des travaux.
/// Le 29 février est ramené au dernier jour de février de l'année suivante.
/// Ce repère ne constate ni la levée des réserves ni l'absence d'opposition.
pub fn retention_release(reception: i32) -> Option<i32> {
    let mut date = Date::parse(reception)?;
    if date.year == 9999 {
        return None;
    }
    date.year += 1;
    date.day = date.day.min(date.last_day());
    Some(date.packed())
}

/// Loi 71-584, article 1. Sur la base TTC fournie en centimes, le prototype
/// arrondit le plafond vers le bas pour ne pas dépasser 5 % de cette base.
/// Ce contrôle ne modifie pas les calculs historiques du journal.
pub fn retention_limit(ttc: i64) -> Option<i64> {
    (0..=MAX_SAFE_INTEGER).contains(&ttc).then_some(ttc / 20)
}
