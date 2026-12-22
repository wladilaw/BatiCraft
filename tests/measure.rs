//! Scénarios de métré fictifs, sans dépendance au logiciel de référence.
use baticraft::measure::{Opening, wall_area};
use baticraft::{Line, Quote, Totals};

fn opening(x_mm: u64, y_mm: u64, width_mm: u64, height_mm: u64) -> Opening {
    Opening {
        x_mm,
        y_mm,
        width_mm,
        height_mm,
    }
}

#[test]
fn dev_005_bill_only_the_painted_surface() {
    let door = opening(1500, 0, 1000, 2000);
    let area = wall_area(5000, 3000, &[door]).unwrap();
    assert_eq!(area.net_mm2, 13_000_000);
    assert_eq!(area.quantity_milli, 13_000);

    // 13 m² à 80 €/m², 5 % de remise et 20 % de TVA.
    let mut quote = Quote::default();
    quote
        .add_line(Line {
            quantity_milli: area.quantity_milli,
            unit_price_cents: 8000,
            discount_bps: 500,
            vat_bps: 2000,
        })
        .unwrap();
    assert_eq!(
        quote.totals().unwrap(),
        Totals {
            net_cents: 98_800,
            vat_cents: 19_760,
            total_cents: 118_560,
        }
    );
}

#[test]
fn shared_edges_are_allowed_and_rounding_happens_after_all_deductions() {
    let mut openings = [opening(40, 90, 30, 10), opening(70, 90, 30, 10)];
    for _ in 0..2 {
        let area = wall_area(100, 100, &openings).unwrap();
        assert_eq!(area.net_mm2, 9400);
        assert_eq!(area.quantity_milli, 9);
        openings.reverse();
    }
}

#[test]
fn half_a_thousandth_is_the_smallest_billable_area() {
    assert!(wall_area(1, 499, &[]).is_err());
    assert_eq!(wall_area(1, 500, &[]).unwrap().quantity_milli, 1);
    assert!(wall_area(1000, 1000, &[opening(0, 0, 1000, 1000)]).is_err());
    assert!(wall_area(1000, 1, &[opening(0, 0, 501, 1)]).is_err());
}

#[test]
fn reject_empty_or_out_of_bounds_rectangles() {
    assert!(wall_area(0, 1000, &[]).is_err());
    assert!(wall_area(1000, 0, &[]).is_err());
    for invalid in [
        opening(0, 0, 0, 50),
        opening(0, 0, 50, 0),
        opening(1, 0, 1000, 50),
        opening(0, 1, 50, 1000),
        opening(u64::MAX, 0, 2, 2),
        opening(0, u64::MAX, 2, 2),
    ] {
        assert!(wall_area(1000, 1000, &[invalid]).is_err());
    }
}

#[test]
fn reject_crossing_openings_even_without_a_corner_inside() {
    let vertical = opening(400, 0, 200, 1000);
    let horizontal = opening(0, 400, 1000, 200);
    assert!(wall_area(1000, 1000, &[vertical, horizontal]).is_err());
}

#[test]
fn reject_unrepresentable_quantities_without_wrapping() {
    let largest = wall_area(u64::MAX, 1000, &[]).unwrap();
    assert_eq!(largest.quantity_milli, u64::MAX);
    assert!(wall_area(u64::MAX, 1001, &[]).is_err());
    assert!(wall_area(u64::MAX, u64::MAX, &[]).is_err());
}
