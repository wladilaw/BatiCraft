//! FAC-011 / FAC-012 / FAC-013. Situations de travaux et avenants.
//! Les cumuls en centimes sont arrondis avant soustraction. Pour les retraits,
//! le demi-centime s'arrondit comme pour le poste positif correspondant.
use crate::billing::{BillingError, MAX_SAFE_INTEGER};
use crate::{SCALE, study::period_net};
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, BillingError>;

fn amount(n: i64) -> Result<i64> {
    if !(-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&n) {
        return Err(BillingError::InvalidAmount);
    }
    Ok(n)
}

pub fn at(n: i64, bp: i32) -> Result<i64> {
    amount(n)?;
    let bp = u64::try_from(bp).map_err(|_| BillingError::InvalidProrata)?;
    let n_abs = n.unsigned_abs();
    let value = period_net(n_abs, SCALE, 0, bp).map_err(|_| BillingError::InvalidProrata)?;
    Ok(n.signum() * value as i64)
}

fn fraction(n: i64, done: i64, total: i64) -> Result<i64> {
    if !(0..=MAX_SAFE_INTEGER).contains(&n)
        || !(1..=MAX_SAFE_INTEGER).contains(&total)
        || !(0..=total).contains(&done)
    {
        return Err(BillingError::InvalidProrata);
    }
    period_net(n as u64, total as u64, 0, done as u64)
        .map(|part| part as i64)
        .map_err(|_| BillingError::InvalidProrata)
}

pub fn ratio(done: i64, total: i64) -> Result<i32> {
    fraction(SCALE as i64, done, total).map(|p| p as i32)
}

/// Les travaux sont positifs et les retraits d'avenant négatifs. Seules
/// les moins-values du devis initial sont ventilées sur les lignes de travaux.
#[derive(Clone, Copy, Debug)]
pub struct Row {
    pub net: i64,
    pub share: i64,
    pub tax_bp: i32,
    pub deduction: bool,
    pub before: i32,
    pub after: i32,
}

impl Row {
    fn validate(self) -> Result<()> {
        amount(self.net)?;
        if !(0..=10_000).contains(&self.tax_bp)
            || !(0..=10_000).contains(&self.before)
            || !(0..=10_000).contains(&self.after)
            || !(0..=self.net.max(0)).contains(&self.share)
            || (self.deduction && self.net >= 0)
        {
            return Err(BillingError::InvalidProrata);
        }
        Ok(())
    }

    fn adjusted(self) -> i64 {
        self.net - self.share
    }
}

#[derive(Default, Debug)]
struct Portion {
    total: i64,
    done: i64,
}

impl Portion {
    fn add(&mut self, total: i64, done: i64) -> Result<()> {
        self.total = amount(self.total + total)?;
        self.done = amount(self.done + done)?;
        Ok(())
    }

    // Répartir uniquement le reliquat. La dernière part solde exactement
    // le cumul, même en présence de plusieurs arrondis à un demi-centime.
    fn take(&mut self, share: i64) -> Result<i64> {
        if share == 0 {
            return Ok(0);
        }
        let part = fraction(self.done, share, self.total)?;
        self.total -= share;
        self.done -= part;
        Ok(part)
    }
}

/// Indicateur de synthèse du marché après avenants. Il ne sert jamais de
/// base de calcul des montants déjà facturés par poste.
pub fn summary(rows: &[Row], previous: i32) -> Result<i32> {
    if !(0..=10_000).contains(&previous) {
        return Err(BillingError::InvalidProrata);
    }
    let mut total = 0i128;
    let mut done = 0i128;
    let mut complete = true;
    let mut remaining = BTreeMap::<i32, i128>::new();
    for row in rows {
        row.validate()?;
        if row.deduction {
            continue;
        }
        let net = row.adjusted();
        let value = at(net, row.after)?;
        total += i128::from(net);
        done += i128::from(value);
        *remaining.entry(row.tax_bp).or_default() += i128::from(net - value);
        complete &= net == 0 || row.after == 10_000;
    }
    if remaining.values().any(|&left| left < 0) {
        return Err(BillingError::Overpayment);
    }
    if complete {
        return Ok(10_000);
    }
    if done == 0 {
        return Ok(0);
    }
    if done >= total {
        return Err(BillingError::ZeroInvoice);
    }
    let p = (done * i128::from(SCALE) + total / 2) / total;
    Ok(previous.max(p.clamp(1, 9999) as i32))
}

fn global(rows: &[Row], rate: i32) -> Result<Vec<i64>> {
    let mut portions = BTreeMap::<i32, Portion>::new();
    for row in rows.iter().filter(|r| r.deduction) {
        portions
            .entry(row.tax_bp)
            .or_default()
            .add(-row.net, at(-row.net, rate)?)?;
    }
    let mut values = Vec::with_capacity(rows.len());
    for row in rows {
        let mut n = at(row.adjusted(), rate)?;
        if row.share > 0 {
            let p = portions
                .get_mut(&row.tax_bp)
                .ok_or(BillingError::InvalidProrata)?;
            n += p.take(row.share)?;
        }
        values.push(n);
    }
    Ok(values)
}

// Passer d'un avancement global au détail fige les arrondis sur la dernière
// situation globale. Le solde reprend toutes les parts non consommées.
fn detailed(
    rows: &[Row],
    seed: &[i64],
    anchor: i32,
    after: bool,
    complete: bool,
) -> Result<Vec<i64>> {
    let mut portions = BTreeMap::<i32, Portion>::new();
    let mut values = vec![0; rows.len()];
    for (i, row) in rows.iter().enumerate() {
        if row.deduction {
            continue;
        }
        let p = if after { row.after } else { row.before };
        let net = row.adjusted();
        values[i] = at(net, p)?;
        if row.share == 0 {
            continue;
        }
        let prior = seed[i] - at(net, anchor)?;
        let rest = row.share - prior;
        let part = if complete {
            rest
        } else {
            fraction(rest, i64::from(p - anchor), i64::from(10_000 - anchor))?
        };
        values[i] += prior + part;
        portions.entry(row.tax_bp).or_default().add(rest, part)?;
    }
    for (i, row) in rows.iter().enumerate().filter(|(_, r)| r.deduction) {
        let p = portions
            .get_mut(&row.tax_bp)
            .ok_or(BillingError::InvalidProrata)?;
        values[i] = seed[i] - p.take(seed[i] - row.net)?;
    }
    Ok(values)
}

#[derive(Default, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tax {
    pub net: i64,
    pub vat: i64,
}

#[derive(Debug)]
pub struct Period {
    pub lines: Vec<i64>,
    pub taxes: BTreeMap<i32, Tax>,
}

pub fn period(
    rows: &[Row],
    from: i32,
    to: i32,
    anchor: Option<i32>,
    deduction: Option<(i32, i64)>,
) -> Result<Period> {
    for row in rows {
        row.validate()?;
    }
    if !(0..=10_000).contains(&from) || !(0..=10_000).contains(&to) {
        return Err(BillingError::InvalidProrata);
    }
    let (low, high) = if let Some(rate) = anchor {
        if !(0..10_000).contains(&rate) {
            return Err(BillingError::InvalidProrata);
        }
        let seed = global(rows, rate)?;
        (
            detailed(rows, &seed, rate, false, false)?,
            detailed(rows, &seed, rate, true, to == 10_000)?,
        )
    } else {
        (global(rows, from)?, global(rows, to)?)
    };
    let mut bases = BTreeMap::<i32, (i128, i128)>::new();
    let mut lines = Vec::with_capacity(rows.len());
    for (i, row) in rows.iter().enumerate() {
        let base = bases.entry(row.tax_bp).or_default();
        base.0 += i128::from(low[i]);
        base.1 += i128::from(high[i]);
        lines.push(high[i] - low[i]);
    }
    if let Some((rate, n)) = deduction {
        let x = bases.get_mut(&rate).ok_or(BillingError::Overpayment)?;
        if amount(n)? <= 0 || x.1 - x.0 < i128::from(n) {
            return Err(BillingError::Overpayment);
        }
        x.1 -= i128::from(n);
    }
    let mut taxes = BTreeMap::new();
    for (bp, (lo, hi)) in bases {
        let lo = i64::try_from(lo).map_err(|_| BillingError::InvalidAmount)?;
        let hi = i64::try_from(hi).map_err(|_| BillingError::InvalidAmount)?;
        let vat = at(hi, bp)? - at(lo, bp)?;
        taxes.insert(bp, Tax { net: hi - lo, vat });
    }
    Ok(Period { lines, taxes })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn work(net: i64, before: i32, after: i32) -> Row {
        Row {
            net,
            share: 0,
            tax_bp: 2000,
            deduction: false,
            before,
            after,
        }
    }

    #[test]
    fn signed_rounding_and_limits() {
        assert_eq!(at(-1, 5000), Ok(-1));
        assert_eq!(at(1, 5000), Ok(1));
        assert_eq!(ratio(10_000, 50_000), Ok(2000));
        assert_eq!(ratio(MAX_SAFE_INTEGER, MAX_SAFE_INTEGER), Ok(10_000));
        assert!(ratio(0, 0).is_err());
        assert!(at(i64::MIN, 1).is_err());
        assert!(at(1, 10_001).is_err());
        assert!(at(-1, -1).is_err());
    }

    #[test]
    fn work_and_replacement() {
        let wall = work(100_000, 2000, 5000);
        let stage = period(&[wall], 2000, 5000, Some(0), None).unwrap();
        assert_eq!(stage.lines, [30_000]);
        assert_eq!(stage.taxes[&2000].vat, 6000);
        let rows = [
            work(100_000, 4000, 10_000),
            work(-60_000, 0, 10_000),
            work(48_000, 0, 5000),
        ];
        let rate = summary(&rows, 0).unwrap();
        assert_eq!(rate, 7273);
        let stage = period(&rows, 4000, rate, Some(4000), None).unwrap();
        assert_eq!(stage.lines, [60_000, -60_000, 24_000]);
        assert_eq!(stage.taxes[&2000].net, 24_000);
        assert_eq!(stage.taxes[&2000].vat, 4800);
    }

    #[test]
    fn transition_from_global_preserves_all_cents() {
        for anchor in [1, 500, 3000, 3333, 5000, 7777, 9999] {
            let mut rows = [
                work(103, anchor, 10_000),
                work(205, anchor, 10_000),
                work(-17, 0, 0),
                work(-14, 0, 0),
            ];
            rows[0].share = 10;
            rows[1].share = 21;
            rows[2].deduction = true;
            rows[3].deduction = true;
            let first = period(&rows, 0, anchor, None, None).unwrap();
            let last = period(&rows, anchor, 10_000, Some(anchor), None).unwrap();
            for (i, row) in rows.iter().enumerate() {
                assert_eq!(first.lines[i] + last.lines[i], row.net);
            }
            assert_eq!(first.taxes[&2000].vat + last.taxes[&2000].vat, 55);
            assert_eq!(last.lines.iter().sum::<i64>(), last.taxes[&2000].net);
        }
    }

    #[test]
    fn deduction_uses_cumulative_vat() {
        let rows = [work(13, 0, 0)];
        let last = period(&rows, 5000, 10_000, None, Some((2000, 1))).unwrap();
        assert_eq!(last.taxes[&2000].net, 5);
        assert_eq!(last.taxes[&2000].vat, 1);
        assert!(period(&rows, 5000, 10_000, None, Some((2000, 7))).is_err());
        assert!(period(&rows, 5000, 10_000, None, Some((1000, 1))).is_err());
        let unfinished = [work(1, 0, 9999)];
        assert_eq!(summary(&unfinished, 0), Err(BillingError::ZeroInvoice));
        let excess = [work(500, 0, 9000), work(-250, 0, 0)];
        assert_eq!(summary(&excess, 0), Err(BillingError::Overpayment));
    }
}
