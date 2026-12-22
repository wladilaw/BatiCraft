use baticraft::{Line, Quote, Totals};
use std::io::{self, BufRead};
use std::process::ExitCode;

const HELP: &str = "Usage: baticraft demo | quote\nquote lit une ligne par poste sur l'entrée standard\nquantité_millièmes;prix_unitaire_HT_centimes;remise_pb;tva_pb";
const DEMO: &str = "2500;4000;1000;1000\n1000;10000;0;2000\n";

fn parse_line(raw: &str) -> Result<Line, &'static str> {
    let mut fields = raw.split(';');
    let mut values = [0u64; 4];
    for field in &mut values {
        let text = fields.next().ok_or("quatre colonnes attendues")?.trim();
        if text.is_empty() || !text.bytes().all(|c| c.is_ascii_digit()) {
            return Err("entier décimal non signé attendu");
        }
        *field = text.parse().map_err(|_| "entier trop grand")?;
    }
    if fields.next().is_some() {
        return Err("quatre colonnes attendues");
    }
    let [quantity_milli, unit_price_cents, discount_bps, vat_bps] = values;
    Ok(Line {
        quantity_milli,
        unit_price_cents,
        discount_bps,
        vat_bps,
    })
}

fn calculate(input: impl BufRead) -> Result<Totals, String> {
    let mut quote = Quote::default();
    for (i, row) in input.lines().enumerate() {
        let context = |message| format!("ligne {} — {message}", i + 1);
        let raw = row.map_err(|e| context(e.to_string()))?;
        let item = parse_line(&raw).map_err(|e| context(e.to_string()))?;
        quote.add_line(item).map_err(|e| context(e.to_string()))?;
    }
    quote.totals().map_err(|e| e.to_string())
}

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let result = match (args.next().as_deref().and_then(|a| a.to_str()), args.next()) {
        (Some("demo"), None) => calculate(DEMO.as_bytes()),
        (Some("quote"), None) => calculate(io::stdin().lock()),
        (Some("-h" | "--help"), None) => {
            println!("{HELP}");
            return ExitCode::SUCCESS;
        }
        _ => Err(HELP.to_owned()),
    };
    match result {
        Ok(t) => {
            println!(
                "HT={} TVA={} TTC={}",
                t.net_cents, t.vat_cents, t.total_cents
            );
            ExitCode::SUCCESS
        }
        Err(msg) => {
            eprintln!("{msg}");
            ExitCode::from(2)
        }
    }
}
