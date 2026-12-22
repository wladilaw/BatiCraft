//! DEV-003. Données fictives et convention d'arrondi propre au prototype.
use baticraft::lots::{Lot, Phase, Project, Tranche};
use baticraft::{Line, Totals};

fn line(price: u64, vat: u64) -> Line {
    Line {
        quantity_milli: 1000,
        unit_price_cents: price,
        discount_bps: 0,
        vat_bps: vat,
    }
}

fn phase(lots: Vec<Vec<Line>>) -> Phase {
    Phase {
        lots: lots.into_iter().map(|lines| Lot { lines }).collect(),
    }
}

#[test]
fn dev_003_move_two_lots_preserves_global_tax() {
    let mut project = Project {
        tranches: vec![
            Tranche {
                phases: vec![phase(vec![vec![line(3, 2000)], vec![line(3, 2000)]])],
            },
            Tranche {
                phases: vec![phase(vec![vec![line(100, 1000)]])],
            },
        ],
    };
    let expected = Totals {
        net_cents: 106,
        vat_cents: 11,
        total_cents: 117,
    };
    assert_eq!(project.subtotal(0).unwrap(), 6);
    assert_eq!(project.subtotal(1).unwrap(), 100);
    assert_eq!(project.totals().unwrap(), expected);

    project.move_phase(0, 0, 1).unwrap();
    assert!(project.tranches[0].phases.is_empty());
    assert_eq!(project.tranches[1].phases.len(), 2);
    assert_eq!(project.tranches[1].phases[1].lots.len(), 2);
    assert_eq!(project.subtotal(0).unwrap(), 0);
    assert_eq!(project.subtotal(1).unwrap(), 106);
    assert_eq!(project.totals().unwrap(), expected);
}

fn ordered_project() -> Project {
    Project {
        tranches: vec![
            Tranche {
                phases: vec![phase(vec![vec![line(1, 0)]])],
            },
            Tranche {
                phases: vec![
                    phase(vec![vec![line(2, 0)]]),
                    phase(vec![vec![line(3, 0), line(4, 0)], vec![line(5, 0)]]),
                    phase(vec![vec![line(6, 0)]]),
                ],
            },
        ],
    }
}

fn prices(tranche: &Tranche) -> Vec<Vec<Vec<u64>>> {
    tranche
        .phases
        .iter()
        .map(|p| {
            p.lots
                .iter()
                .map(|l| l.lines.iter().map(|row| row.unit_price_cents).collect())
                .collect()
        })
        .collect()
}

#[test]
fn moving_backwards_appends_the_middle_phase_in_order() {
    let mut project = ordered_project();
    project.move_phase(1, 1, 0).unwrap();
    assert_eq!(
        prices(&project.tranches[0]),
        vec![vec![vec![1]], vec![vec![3, 4], vec![5]]]
    );
    assert_eq!(
        prices(&project.tranches[1]),
        vec![vec![vec![2]], vec![vec![6]]]
    );
}

#[test]
fn invalid_moves_are_atomic_and_valid_same_tranche_moves_are_noops() {
    let mut project = ordered_project();
    let before: Vec<_> = project.tranches.iter().map(prices).collect();
    assert!(project.subtotal(2).is_err());
    project.move_phase(1, 1, 1).unwrap();
    assert_eq!(
        project.tranches.iter().map(prices).collect::<Vec<_>>(),
        before
    );
    for (from, index, to) in [
        (0, 0, 2),
        (2, 0, 0),
        (1, 3, 0),
        (0, 1, 0),
        (2, 0, 2),
        (1, 1, usize::MAX),
    ] {
        assert!(project.move_phase(from, index, to).is_err());
        assert_eq!(
            project.tranches.iter().map(prices).collect::<Vec<_>>(),
            before
        );
    }
}

#[test]
fn discounts_and_vat_apply_across_tranches() {
    let discounted = Line {
        discount_bps: 5000,
        ..line(6, 2000)
    };
    let project = Project {
        tranches: vec![
            Tranche {
                phases: vec![phase(vec![vec![discounted]])],
            },
            Tranche {
                phases: vec![phase(vec![vec![line(3, 2000)]])],
            },
        ],
    };
    assert_eq!(project.subtotal(0).unwrap(), 3);
    // Chaque tranche isolée donnerait 1 centime de TVA, le devis entier aussi.
    assert_eq!(
        project.totals().unwrap(),
        Totals {
            net_cents: 6,
            vat_cents: 1,
            total_cents: 7
        }
    );
}

#[test]
fn empty_invalid_and_overflowing_projects_fail_explicitly() {
    use baticraft::QuoteError;
    use baticraft::lots::ProjectError;

    let mut project = Project {
        tranches: vec![Tranche::default()],
    };
    assert_eq!(project.subtotal(0), Ok(0));
    assert_eq!(
        project.totals(),
        Err(ProjectError::Quote(QuoteError::Empty))
    );
    for (lines, error) in [
        (vec![line(10, 10_001)], QuoteError::InvalidVat),
        (vec![line(u64::MAX, 0), line(1, 2000)], QuoteError::Overflow),
    ] {
        project.tranches[0].phases = vec![phase(vec![lines])];
        assert_eq!(project.subtotal(0), Err(ProjectError::Quote(error)));
        assert_eq!(project.totals(), Err(ProjectError::Quote(error)));
    }
}
