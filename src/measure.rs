//! Métrés rectangulaires en millimètres pour une ligne de devis au m².

use std::fmt;

/// Rectangles repérés depuis le même coin du mur. Deux bords peuvent se toucher.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Opening {
    pub x_mm: u64,
    pub y_mm: u64,
    pub width_mm: u64,
    pub height_mm: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WallArea {
    /// Surface réelle après déduction des ouvertures, en mm².
    pub net_mm2: u128,
    /// Millièmes de m² directement utilisables pour [`crate::Line::quantity_milli`].
    pub quantity_milli: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeasureError {
    ZeroDimension,
    OutsideWall,
    Overlap,
    ZeroQuantity,
    Overflow,
}

impl fmt::Display for MeasureError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::ZeroDimension => "les dimensions doivent être strictement positives",
            Self::OutsideWall => "une ouverture dépasse les limites du mur",
            Self::Overlap => "des ouvertures se chevauchent",
            Self::ZeroQuantity => "la surface nette arrondie est nulle",
            Self::Overflow => "la quantité dépasse la capacité du devis",
        })
    }
}

impl std::error::Error for MeasureError {}

/// Mesure un mur, déduit ses ouvertures et arrondit une seule fois au millième
/// de m² le plus proche. Un reste de 500 mm² est arrondi vers le haut.
///
/// Renvoie une erreur si le métré est géométriquement invalide ou si sa
/// quantité arrondie ne peut pas constituer une ligne de devis positive.
pub fn wall_area(
    width_mm: u64,
    height_mm: u64,
    openings: &[Opening],
) -> Result<WallArea, MeasureError> {
    if width_mm == 0 || height_mm == 0 {
        return Err(MeasureError::ZeroDimension);
    }
    // Le produit de deux longueurs u64 est toujours représentable en u128.
    let mut net_mm2 = u128::from(width_mm) * u128::from(height_mm);
    for (index, &o) in openings.iter().enumerate() {
        if o.width_mm == 0 || o.height_mm == 0 {
            return Err(MeasureError::ZeroDimension);
        }
        let right = o
            .x_mm
            .checked_add(o.width_mm)
            .ok_or(MeasureError::OutsideWall)?;
        let top = o
            .y_mm
            .checked_add(o.height_mm)
            .ok_or(MeasureError::OutsideWall)?;
        if right > width_mm || top > height_mm {
            return Err(MeasureError::OutsideWall);
        }
        // Les bornes de chaque ouverture antérieure sont déjà vérifiées.
        if openings[..index].iter().any(|other| {
            o.x_mm < other.x_mm + other.width_mm
                && other.x_mm < right
                && o.y_mm < other.y_mm + other.height_mm
                && other.y_mm < top
        }) {
            return Err(MeasureError::Overlap);
        }
        net_mm2 -= u128::from(o.width_mm) * u128::from(o.height_mm);
    }
    let quantity_milli = crate::rounded(net_mm2, 1_000).map_err(|_| MeasureError::Overflow)?;
    if quantity_milli == 0 {
        return Err(MeasureError::ZeroQuantity);
    }
    Ok(WallArea {
        net_mm2,
        quantity_milli,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Line, Quote};

    fn opening(x_mm: u64, y_mm: u64, width_mm: u64, height_mm: u64) -> Opening {
        Opening {
            x_mm,
            y_mm,
            width_mm,
            height_mm,
        }
    }

    #[test]
    fn dev_005_wall_with_door_to_quote() {
        let area = wall_area(5000, 3000, &[opening(2000, 0, 1000, 2000)]).unwrap();
        assert_eq!(area.net_mm2, 13_000_000);
        assert_eq!(area.quantity_milli, 13_000);
        let mut quote = Quote::default();
        quote
            .add_line(Line {
                quantity_milli: area.quantity_milli,
                unit_price_cents: 2_500,
                discount_bps: 0,
                vat_bps: 2000,
            })
            .unwrap();
        assert_eq!(quote.totals().unwrap().total_cents, 39_000);
    }

    #[test]
    fn deduct_touching_openings_before_rounding() {
        let openings = [opening(0, 0, 10, 25), opening(10, 0, 10, 25)];
        let net = wall_area(100, 100, &openings).unwrap();
        assert_eq!(net.net_mm2, 9500);
        assert_eq!(net.quantity_milli, 10);
        let more = [openings[0], openings[1], opening(0, 25, 1, 1)];
        assert_eq!(wall_area(100, 100, &more).unwrap().quantity_milli, 9);
        assert_eq!(wall_area(100, 100, &[]).unwrap().quantity_milli, 10);
    }

    #[test]
    fn reject_empty_or_subprecision_measurements() {
        assert_eq!(wall_area(0, 400, &[]), Err(MeasureError::ZeroDimension));
        assert_eq!(
            wall_area(500, 300, &[opening(0, 0, 20, 0)]),
            Err(MeasureError::ZeroDimension)
        );
        assert_eq!(
            wall_area(500, 300, &[opening(0, 0, 500, 300)]),
            Err(MeasureError::ZeroQuantity)
        );
        assert_eq!(wall_area(499, 1, &[]), Err(MeasureError::ZeroQuantity));
        assert_eq!(wall_area(500, 1, &[]).unwrap().quantity_milli, 1);
    }

    #[test]
    fn reject_out_of_bounds_or_overlapping_openings() {
        for invalid in [
            opening(20, 0, 81, 10),
            opening(0, 99, 50, 2),
            opening(u64::MAX, 0, 1, 1),
        ] {
            assert_eq!(
                wall_area(100, 100, &[invalid]),
                Err(MeasureError::OutsideWall)
            );
        }
        let first = opening(0, 0, 40, 40);
        for overlapping in [first, opening(39, 39, 10, 10), opening(5, 5, 10, 10)] {
            assert_eq!(
                wall_area(100, 100, &[first, overlapping]),
                Err(MeasureError::Overlap)
            );
        }
    }

    #[test]
    fn large_areas_checked_after_deductions() {
        assert_eq!(
            wall_area(u64::MAX, u64::MAX, &[]),
            Err(MeasureError::Overflow)
        );
        let net = wall_area(u64::MAX, 1001, &[opening(0, 0, u64::MAX, 1)]).unwrap();
        assert_eq!(net.quantity_milli, u64::MAX);
    }
}
