//! Démonstration sur données inventées. Aucun document commercial n'est émis.
use baticraft::Line;
use baticraft::sections::{Item, summarize};
use baticraft::study::{Price, Sale, allocate, period_net};

fn euros(cents: u64) -> String {
    format!("{},{:02} €", cents / 100, cents % 100)
}

fn main() {
    let price = Price::from_outlay(10000, 1000, Sale::Markup(2000)).unwrap();
    println!(
        "Chiffrage • coût {} • vente HT {}",
        euros(price.cost),
        euros(price.sale)
    );
    let shares = allocate(10000, &[Some(2 * 10000), Some(5000)]).unwrap();
    println!(
        "Frais • fournitures {} • pose {}",
        euros(shares[0]),
        euros(shares[1])
    );
    let position = |unit_price_cents, vat_bps| Item::Position {
        line: Line {
            quantity_milli: 1000,
            unit_price_cents,
            discount_bps: 0,
            vat_bps,
        },
        optional: false,
    };
    let quote = summarize(&[
        position(10000, 1000),
        Item::Section {
            children: vec![position(8000, 2000)],
            optional: true,
        },
    ])
    .unwrap();
    println!(
        "Devis • retenu {} TTC • option {} TTC",
        euros(quote.included.total_cents),
        euros(quote.optional.total_cents)
    );
    for (before, after) in [(0, 10), (10, 25), (25, 50)] {
        let amount = period_net(100_000, 50, before, after).unwrap();
        println!(
            "Travaux • {after}/50 m² cumulés • {} HT sur la période",
            euros(amount)
        );
    }
}
