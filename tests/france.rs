use baticraft::billing::{MAX_SAFE_INTEGER, retention};
use baticraft::france::{payment_deadline, retention_limit, retention_release};

#[test]
fn ordinary_deadline_is_measured_from_performance() {
    assert_eq!(payment_deadline(20260205, 20260131, 0), Some(20260302));
    // Une émission tardive ne décale pas la date de référence.
    assert_eq!(payment_deadline(20260401, 20260131, 0), Some(20260302));
    assert_eq!(payment_deadline(20260205, 0, 0), None);
}

#[test]
fn agreed_deadlines_are_measured_from_issue() {
    // Exemple Service Public Entreprendre, fiche F23211.
    assert_eq!(payment_deadline(20260801, 20260730, 2), Some(20260930));
    assert_eq!(payment_deadline(20260801, 20260730, 3), Some(20261015));
    assert_eq!(payment_deadline(20261223, 0, 1), Some(20270221));
    assert_eq!(payment_deadline(20261223, 0, 2), Some(20270228));
    assert_eq!(payment_deadline(20261223, 0, 3), Some(20270214));
}

#[test]
fn gregorian_calendar_including_centuries() {
    assert_eq!(payment_deadline(20000201, 20000201, 0), Some(20000302));
    assert_eq!(payment_deadline(21000201, 21000201, 0), Some(21000303));
    assert_eq!(payment_deadline(20240131, 0, 1), Some(20240331));
    assert_eq!(payment_deadline(20260131, 0, 1), Some(20260401));
    assert_eq!(payment_deadline(99991101, 0, 1), Some(99991231));
}

#[test]
fn reject_missing_invalid_or_unrepresentable_dates_and_modes() {
    for bad in [
        i32::MIN,
        -1,
        0,
        9991231,
        20250001,
        20250100,
        20250132,
        20250431,
        20261301,
        21000229,
        100000101,
        i32::MAX,
    ] {
        assert_eq!(payment_deadline(bad, 20261201, 0), None);
        assert_eq!(payment_deadline(20261201, bad, 0), None);
        assert_eq!(retention_release(bad), None);
    }
    for mode in [i32::MIN, -1, 4, i32::MAX] {
        assert_eq!(payment_deadline(20261223, 20261223, mode), None);
    }
    for mode in 0..=3 {
        assert_eq!(payment_deadline(99991231, 99991231, mode), None);
        assert_eq!(payment_deadline(20260801, 20260229, mode), None);
    }
}

#[test]
fn retention_anniversary_follows_reception() {
    assert_eq!(retention_release(20261223), Some(20271223));
    assert_eq!(retention_release(20240229), Some(20250228));
    assert_eq!(retention_release(20230301), Some(20240301));
    assert_eq!(retention_release(99990101), None);
}

#[test]
fn ceiling_in_cents_never_exceeds_five_percent() {
    assert_eq!(retention_limit(200_000), Some(10_000));
    assert_eq!(retention_limit(-1), None);
    assert_eq!(retention_limit(MAX_SAFE_INTEGER + 1), None);
    for ttc in (0..=1000).chain([MAX_SAFE_INTEGER]) {
        let cents = retention_limit(ttc).unwrap();
        assert!(cents * 20 <= ttc && ttc < (cents + 1) * 20);
    }
    // Conserver l'arrondi du journal existant et exposer le contrôle séparément.
    assert_eq!(retention(20_735, 500).unwrap(), 1_037);
    assert_eq!(retention_limit(20_735), Some(1_036));
}
