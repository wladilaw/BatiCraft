use baticraft::sections::{Item, SectionError, summarize};
use baticraft::study::{Price, Sale, StudyError, allocate, period_net};
use baticraft::{Line, QuoteError};

#[test]
fn prx_001_cost_then_sale() {
    let price = Price::from_outlay(10000, 1000, Sale::Markup(2000)).unwrap();
    assert_eq!(
        (price.cost, price.sale, price.profit()),
        (11000, 13200, 2200)
    );
    assert_eq!(
        Price::from_outlay(u64::MAX, 1, Sale::Fixed(0)),
        Err(QuoteError::Overflow)
    );
    assert_eq!(
        Price::from_outlay(u64::MAX, 0, Sale::Markup(1)),
        Err(QuoteError::Overflow)
    );
}

#[test]
fn prx_002_margin_is_not_markup() {
    let price = Price::from_outlay(10000, 0, Sale::Fixed(12500)).unwrap();
    assert_eq!(price.markup_bps(), Some(2500));
    assert_eq!(price.margin_bps(), Some(2000));
    assert_eq!(Price { cost: 0, sale: 500 }.markup_bps(), None);
    assert_eq!(Price { cost: 500, sale: 0 }.margin_bps(), None);
}

#[test]
fn prx_003_fixed_sale_may_lose_money() {
    let price = |c| Price::from_outlay(c, 0, Sale::Fixed(11500)).unwrap();
    assert_eq!(price(10000).profit(), 1500);
    assert_eq!(price(12000).profit(), -500);
    assert_eq!(price(12000).markup_bps(), Some(-417));
}

#[test]
fn prx_004_weighted_costs_include_quantities() {
    let parts = allocate(10000, &[Some(2 * 10000), Some(5000)]).unwrap();
    assert_eq!(parts, [8000, 2000]);
    assert_eq!((15000 + parts[0] / 2, 7500 + parts[1]), (19000, 9500));
}

#[test]
fn prx_005_no_fee_on_locked_prices() {
    assert_eq!(allocate(10000, &[None, Some(5000)]).unwrap(), [0, 10000]);
    assert_eq!(
        allocate(100, &[Some(0), None]),
        Err(StudyError::NoEligibleCost)
    );
    assert_eq!(allocate(0, &[None]).unwrap(), [0]);
}

#[test]
fn residual_cents_never_vanish_or_reach_a_locked_position() {
    for total in (0..1000).chain([u64::MAX]) {
        let shares = allocate(
            total,
            &[Some(u64::MAX), None, Some(u64::MAX), Some(0), Some(1)],
        )
        .unwrap();
        assert_eq!(shares.iter().sum::<u64>(), total);
        assert_eq!((shares[1], shares[3]), (0, 0));
    }
    assert_eq!(allocate(1, &[Some(1), Some(1)]).unwrap(), [1, 0]);
}

#[test]
fn fac_005_percentage_bills_only_the_delta() {
    assert_eq!(period_net(1_000_000, 10000, 3000, 6500), Ok(350_000));
    assert_eq!(period_net(1_000_000, 10000, 6500, 6500), Ok(0));
}

#[test]
fn fac_010_cannot_reduce_progress_or_overbill() {
    assert_eq!(
        period_net(10000, 100, 40, 35),
        Err(StudyError::DecreasingProgress)
    );
    assert_eq!(
        period_net(10000, 100, 0, 101),
        Err(StudyError::AboveContract)
    );
    assert_eq!(
        period_net(10000, 0, 0, 0),
        Err(StudyError::ZeroContractQuantity)
    );
}

#[test]
fn fac_011_progress_uses_quantities() {
    assert_eq!(period_net(100_000, 50, 0, 10), Ok(20_000));
    assert_eq!(period_net(100_000, 50, 10, 25), Ok(30_000));
    assert_eq!(period_net(100_000, 50, 25, 50), Ok(50_000));
}

#[test]
fn cumulative_rounding_closes_the_contract() {
    for amount in [1, 2, 100, 307, 9999, u64::MAX] {
        let billed: u64 = (1..=7)
            .map(|i| period_net(amount, 7, i - 1, i).unwrap())
            .sum();
        assert_eq!(billed, amount);
    }
    assert_eq!(period_net(u64::MAX, u64::MAX, 0, u64::MAX), Ok(u64::MAX));
}

fn item(cents: u64, rate: u64, optional: bool) -> Item {
    Item::Position {
        line: Line {
            quantity_milli: 1000,
            unit_price_cents: cents,
            discount_bps: 0,
            vat_bps: rate,
        },
        optional,
    }
}

fn section(child: Item, optional: bool) -> Item {
    Item::Section {
        children: vec![child],
        optional,
    }
}

#[test]
fn dev_012_six_levels_and_no_seventh() {
    let mut branch = item(100, 2000, false);
    for _ in 1..=6 {
        branch = section(branch, false);
        assert_eq!(
            summarize(std::slice::from_ref(&branch))
                .unwrap()
                .included
                .total_cents,
            120
        );
    }
    assert_eq!(
        summarize(&[section(branch, false)]),
        Err(SectionError::TooDeep)
    );
}

#[test]
fn dev_015_options_do_not_change_included_tax() {
    let summary = summarize(&[
        item(10000, 1000, false),
        Item::Note("Finition".into()),
        section(
            Item::Section {
                children: vec![item(3000, 2000, false), item(5000, 2000, true)],
                optional: false,
            },
            true,
        ),
    ])
    .unwrap();
    assert_eq!(
        (summary.included.total_cents, summary.optional.total_cents),
        (11000, 9600)
    );
    assert_eq!(
        summarize(&[item(10, 10001, true)]),
        Err(SectionError::InvalidLine(QuoteError::InvalidVat))
    );
}

#[test]
fn dev_004_switch_finishes_in_the_quote() {
    for optional in [false, true] {
        let result =
            summarize(&[item(10000, 2000, optional), item(14000, 2000, !optional)]).unwrap();
        assert_eq!(
            result.included.net_cents,
            if optional { 14000 } else { 10000 }
        );
        assert_eq!(
            result.included.total_cents + result.optional.total_cents,
            28800
        );
    }
}

#[test]
fn single_day_intervention_cost_rounds_each_shift_independently() {
    use baticraft::study::intervention_cost;
    assert_eq!(intervention_cost(0, 100), None);
    assert_eq!(intervention_cost(1441, 100), None);
    assert_eq!(intervention_cost(1440, u64::MAX), None);
    assert_eq!(intervention_cost(60, u64::MAX), Some(u64::MAX));
    assert_eq!(intervention_cost(30, 101), Some(51));
    assert_eq!(intervention_cost(420, 2000), Some(14000));
    assert_eq!(intervention_cost(60, 0), Some(0));
}
