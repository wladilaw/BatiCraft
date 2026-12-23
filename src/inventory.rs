//! Stock physique en millièmes d'unité et valeur HT en centimes.
//! Une sortie répartit la valeur réelle du stock, sans multiplier un PMP déjà arrondi.
use crate::billing::MAX_SAFE_INTEGER;

fn valid(n: i64) -> bool {
    (0..=MAX_SAFE_INTEGER).contains(&n)
}

fn ratio(a: i64, b: i64, div: i64) -> Option<i64> {
    if !valid(a) || !valid(b) || !valid(div) || div == 0 {
        return None;
    }
    let v = (i128::from(a) * i128::from(b) + i128::from(div) / 2) / i128::from(div);
    i64::try_from(v).ok().filter(|&x| valid(x))
}

pub fn line(qty: i64, price: i64) -> Option<i64> {
    ratio(qty, price, 1000)
}
pub fn quantity(value: i64, price: i64) -> Option<i64> {
    ratio(value, 1000, price)
}

pub fn packs(need: i64, size: i64) -> Option<i64> {
    if !valid(need) || !valid(size) || size == 0 {
        return None;
    }
    let count = (need + size - 1) / size;
    (count * size <= MAX_SAFE_INTEGER).then_some(count)
}

pub fn shortage(target: i64, available: i64, ordered: i64) -> Option<i64> {
    [target, available, ordered]
        .into_iter()
        .all(valid)
        .then(|| (target - available - ordered).max(0))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Balance {
    pub qty: i64,
    pub value: i64,
}

impl Balance {
    pub fn average(self) -> Option<i64> {
        ratio(self.value, 1000, self.qty)
    }
    /// Un retour contre-passe la valeur du bon. Si les sorties antérieures
    /// empêchent de la reprendre, on sort au coût moyen et on expose l'écart.
    pub fn returned(self, units: i64, document_value: i64) -> Option<Self> {
        if units <= 0 || !valid(document_value) {
            return None;
        }
        let mut after = self.movement(-units, 0)?;
        if after.qty > 0 && document_value < self.value {
            after.value = self.value - document_value;
            after.average()?;
        }
        Some(after)
    }
    pub fn movement(self, delta: i64, incoming: i64) -> Option<Self> {
        if !valid(self.qty)
            || !valid(self.value)
            || !valid(incoming)
            || (self.qty == 0 && self.value != 0)
            || delta == 0
        {
            return None;
        }
        let qty = self.qty.checked_add(delta)?;
        if !valid(qty) {
            return None;
        }
        let value = if delta > 0 {
            self.value + incoming
        } else if incoming == 0 {
            self.value - ratio(self.value, -delta, self.qty)?
        } else {
            return None;
        };
        if !valid(value) {
            return None;
        }
        let result = Self { qty, value };
        if qty > 0 {
            result.average()?;
        }
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn returns_at_delivery_price_or_keep_residual_difference() {
        let start = Balance::default().movement(5000, 5000).unwrap();
        let mixed = start.movement(5000, 10000).unwrap();
        assert_eq!(mixed.returned(5000, 10000), Some(start));
        let half = mixed.movement(-5000, 0).unwrap();
        assert_eq!(half.returned(5000, 10000), Some(Balance::default()));
        assert_eq!(half.returned(4000, 8000).unwrap().value, 1500);
        assert!(half.returned(5001, 10000).is_none());
        assert!(half.returned(1, -1).is_none());
    }
    #[test]
    fn stock_and_inventory() {
        let start = Balance::default().movement(20000, 24000).unwrap();
        let mid = start.movement(-7000, 0).unwrap();
        assert_eq!(
            mid,
            Balance {
                qty: 13000,
                value: 15600
            }
        );
        assert_eq!(mid.movement(9000 - mid.qty, 0).unwrap().value, 10800);
        assert!(mid.movement(-13001, 0).is_none());
        assert_eq!(mid.movement(-13000, 0), Some(Balance::default()));
    }
    #[test]
    fn conserve_all_cents_across_sites() {
        let mut a = Balance {
            qty: 3000,
            value: 1000,
        };
        let mut b = Balance::default();
        for n in [333, 334, 333] {
            let after = a.movement(-1000, 0).unwrap();
            assert_eq!(a.value - after.value, n);
            b = b.movement(1000, n).unwrap();
            a = after;
            assert_eq!(a.value + b.value, 1000);
        }
        assert_eq!(a, Balance::default());
        assert_eq!(b.average(), Some(333));
    }
    #[test]
    fn replenishment_pack_and_amount() {
        assert_eq!(shortage(10000, 4000, 0), Some(6000));
        assert_eq!(shortage(10000, 4000, 7000), Some(0));
        assert_eq!(packs(25000, 12000), Some(3));
        assert_eq!(quantity(4800, 1200), Some(4000));
        assert_eq!(line(1250, 102), Some(128));
        assert_eq!(quantity(100, 0), None);
    }
    #[test]
    fn bounds() {
        assert_eq!(Balance::default().movement(i64::MIN, 0), None);
        assert_eq!(Balance::default().movement(1, MAX_SAFE_INTEGER), None);
        assert_eq!(line(MAX_SAFE_INTEGER, MAX_SAFE_INTEGER), None);
        assert_eq!(packs(2, 0), None);
        assert_eq!(packs(MAX_SAFE_INTEGER, 2), None);
        assert_eq!(shortage(-1, 0, 0), None);
    }
}
