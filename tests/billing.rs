//! Conservation des montants sur des échéanciers et règlements fictifs.
use baticraft::billing::{
    MAX_SAFE_INTEGER as MAX, allocation, installment, invoice_due, prorata, retention,
};

#[test]
fn all_installments_are_positive_and_the_last_one_absorbs_every_spare_cent() {
    for count in 1..=12 {
        let n = i64::from(count);
        for total in (n..=200).chain([MAX - 1, MAX]) {
            let mut remaining = total;
            for index in 0..count {
                let part = installment(total, count, index).unwrap();
                assert!(part > 0);
                assert_eq!(
                    part,
                    if index + 1 == count {
                        remaining
                    } else {
                        total / n
                    }
                );
                remaining -= part;
            }
            assert_eq!(remaining, 0);
        }
        assert!(installment(n - 1, count, 0).is_err());
        assert!(installment(n, count, count).is_err());
    }
}

#[test]
fn payment_clears_outstanding_invoices_in_order_and_keeps_any_surplus() {
    // Une facture avec acompte, une déjà soldée et une partiellement réglée.
    let invoices = [
        (120_000, 30_000, 0),
        (12_000, 0, 12_000),
        (10_000, 0, 9_999),
    ];
    for payment in [0, 1, 89_999, 90_000, 90_001, 90_002, MAX] {
        let mut available = payment;
        let mut outstanding = 0;
        for (gross, deposit, paid) in invoices {
            let debt = invoice_due(gross, deposit, paid).unwrap();
            let applied = allocation(available, debt).unwrap();
            assert!(applied == available || applied == debt);
            assert!((0..=debt).contains(&applied));
            available -= applied;
            assert!(available >= 0);
            outstanding += invoice_due(gross, deposit, paid + applied).unwrap();
        }
        assert_eq!(outstanding, (90_001 - payment).max(0));
        assert_eq!(available, (payment - 90_001).max(0));
    }
}

#[test]
fn prorata_always_distributes_the_exact_amount_without_negative_parts() {
    for base in 1..=64 {
        for amount in 0..=base {
            let mut sum = 0;
            for before in 0..base {
                let delta = prorata(amount, before, before + 1, base).unwrap();
                assert!(delta == 0 || delta == 1);
                sum += delta;
                assert_eq!(sum, prorata(amount, 0, before + 1, base).unwrap());
            }
            assert_eq!(sum, amount);
        }
    }
}

#[test]
fn prorata_large_products_preserve_the_cent_on_either_side_of_a_half() {
    let half = MAX / 2;
    // MAX impair, MAX - 1 pair. La première moitié de MAX - 2 est un demi-entier.
    assert_eq!(prorata(MAX - 2, 0, half, MAX - 1).unwrap(), half);
    assert_eq!(prorata(MAX - 2, half, MAX - 1, MAX - 1).unwrap(), half - 1);
    assert_eq!(prorata(MAX - 1, 0, half, MAX).unwrap(), half);
    assert_eq!(prorata(MAX - 1, 0, half + 1, MAX).unwrap(), half);
    assert_eq!(prorata(MAX, 0, MAX, MAX).unwrap(), MAX);
}

#[test]
fn invalid_inputs_are_rejected_before_arithmetic() {
    assert_eq!(MAX, 9_007_199_254_740_991);
    for value in [i64::MIN, -1, MAX + 1, i64::MAX] {
        assert!(invoice_due(value, 0, 0).is_err());
        assert!(invoice_due(MAX, value, value).is_err());
        assert!(allocation(value, 0).is_err());
        assert!(allocation(0, value).is_err());
        assert!(installment(value, 12, 0).is_err());
        assert!(prorata(0, 0, 0, value).is_err());
        assert!(prorata(value, 0, 0, MAX).is_err());
    }
    for count in [i32::MIN, -1, 0, 13, i32::MAX] {
        assert!(installment(MAX, count, 0).is_err());
    }
    for index in [i32::MIN, -1, 12, i32::MAX] {
        assert!(installment(MAX, 12, index).is_err());
    }
}

#[test]
fn retention_rounds_the_invoice_before_deposits_and_stays_within_gross() {
    assert_eq!(retention(200_000, 500), Ok(10_000));
    assert_eq!(retention(9, 500), Ok(0));
    assert_eq!(retention(10, 500), Ok(1));
    for gross in [1, 10, 33_333, MAX] {
        let mut previous = 0;
        for bp in 0..=10_000 {
            let withheld = retention(gross, bp).unwrap();
            assert!((previous..=gross).contains(&withheld));
            let error = i128::from(withheld) * 10_000 - i128::from(gross) * i128::from(bp);
            assert!((-4_999..=5_000).contains(&error));
            previous = withheld;
        }
        assert_eq!(previous, gross);
    }
    for bp in [i32::MIN, -1, 10_001, i32::MAX] {
        assert!(retention(MAX, bp).is_err());
    }
    for gross in [i64::MIN, -1, 0, MAX + 1, i64::MAX] {
        assert!(retention(gross, 500).is_err());
    }
}
