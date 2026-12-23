//! Repères de paiement et de rétractation en France. Toutes les dates
//! sont civiles, au format AAAAMMJJ, sans conversion de fuseau horaire.

use crate::billing::MAX_SAFE_INTEGER;

#[derive(Clone, Copy, PartialEq, Eq)]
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

    fn weekend(self) -> bool {
        // Algorithme de Sakamoto, dimanche = 0. Le mois est validé à la lecture.
        const OFFSETS: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
        let year = self.year - i32::from(self.month < 3);
        let weekday = year + year / 4 - year / 100
            + year / 400
            + OFFSETS[(self.month - 1) as usize]
            + self.day;
        matches!(weekday % 7, 0 | 6)
    }

    fn national_holiday(self) -> bool {
        // Code du travail, L. 3133-1. Ni jours fériés locaux ni autres jours chômés.
        if matches!(
            (self.month, self.day),
            (1, 1) | (5, 1 | 8) | (7, 14) | (8, 15) | (11, 1 | 11) | (12, 25)
        ) {
            return true;
        }
        let easter = Self::easter_sunday(self.year);
        // Lundi de Pâques, Ascension et lundi de Pentecôte.
        [1, 39, 50]
            .into_iter()
            .any(|days| easter.plus_days(days) == Some(self))
    }

    // Comput grégorien de Meeus, Jones et Butcher. Pour 1000..=9999 tous
    // les intermédiaires tiennent dans i32, Pâques tombe en mars ou avril.
    fn easter_sunday(year: i32) -> Self {
        let a = year % 19;
        let b = year / 100;
        let c = year % 100;
        let f = (b + 8) / 25;
        let g = (b - f + 1) / 3;
        let h = (19 * a + b - b / 4 - g + 15) % 30;
        let l = (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
        let m = (a + 11 * h + 22 * l) / 451;
        let date = h + l - 7 * m + 114;
        Self {
            year,
            month: date / 31,
            day: date % 31 + 1,
        }
    }
}

/// Code de la consommation, L. 221-18 et L. 221-19. Dernier jour inclus
/// du délai normal pour une prestation de services à distance ou hors
/// établissement. Suppose l'information complète et aucun jour chômé local.
pub fn consumer_deadline(conclusion: i32) -> Option<i32> {
    let mut last = Date::parse(conclusion)?.plus_days(14)?;
    while last.weekend() || last.national_holiday() {
        last = last.plus_days(1)?;
    }
    Some(last.packed())
}

/// Code de la consommation, L. 221-10. Repère prudent hors établissement,
/// hors dérogations. Laisser passer sept jours civils complets après la
/// conclusion. Le report de L. 221-19 vise le délai de rétractation.
pub fn consumer_payment(conclusion: i32) -> Option<i32> {
    Some(Date::parse(conclusion)?.plus_days(8)?.packed())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn national_holidays_match_the_2026_calendar() {
        // Service Public, fiche A18558. Vérifier aussi les jours non fériés.
        let holidays = [
            20260101, 20260406, 20260501, 20260508, 20260514, 20260525, 20260714, 20260815,
            20261101, 20261111, 20261225,
        ];
        let mut day = Date::parse(20260101).unwrap();
        while day.year == 2026 {
            assert_eq!(
                day.national_holiday(),
                holidays.contains(&day.packed()),
                "{}",
                day.packed()
            );
            day = day.plus_days(1).unwrap();
        }
    }

    #[test]
    fn withdrawal_extends_only_when_the_last_day_is_unavailable() {
        assert_eq!(consumer_deadline(20260320), Some(20260403));
        // Samedi 4, dimanche 5 et lundi de Pâques 6 avril.
        for date in 20260321..=20260323 {
            assert_eq!(consumer_deadline(date), Some(20260407));
        }
        assert_eq!(consumer_deadline(20260430), Some(20260515));
        assert_eq!(consumer_deadline(20260511), Some(20260526));
        assert_eq!(consumer_deadline(20261218), Some(20270104));
        assert_eq!(consumer_deadline(20240215), Some(20240229));
        assert_eq!(consumer_deadline(20270315), Some(20270330));
    }

    #[test]
    fn payment_gate_allows_seven_full_calendar_days() {
        assert_eq!(consumer_payment(20260329), Some(20260406));
        assert_eq!(consumer_payment(20261224), Some(20270101));
        assert_eq!(consumer_payment(20240222), Some(20240301));
        assert_eq!(consumer_payment(99991223), Some(99991231));
    }

    #[test]
    fn consumer_dates_fail_closed_on_invalid_or_overflowing_dates() {
        for bad in [i32::MIN, 0, 20260229, 20261301, 99991224, i32::MAX] {
            assert_eq!(consumer_payment(bad), None);
            assert_eq!(consumer_deadline(bad), None);
        }
        assert_eq!(consumer_deadline(99991218), None);
    }
}
