//! Structure de devis. Les sections et les lignes peuvent être optionnelles.
//! Les sous-totaux affichés ne sont jamais réinjectés dans les bases de TVA.
use crate::{Line, Quote, QuoteError, Totals};

#[derive(Debug, Clone)]
pub enum Item {
    Position { line: Line, optional: bool },
    Section { children: Vec<Item>, optional: bool },
    Note(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SectionError {
    TooDeep,
    InvalidLine(QuoteError),
}

impl From<QuoteError> for SectionError {
    fn from(error: QuoteError) -> Self {
        Self::InvalidLine(error)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Summary {
    pub included: Totals,
    pub optional: Totals,
}

fn walk(
    items: &[Item],
    depth: u8,
    parent_optional: bool,
    buckets: &mut [Quote; 2],
) -> Result<(), SectionError> {
    for item in items {
        match item {
            Item::Note(_) => (),
            Item::Position { line, optional } => {
                let index = usize::from(parent_optional || *optional);
                buckets[index].add_line(*line)?;
            }
            Item::Section { children, optional } => {
                if depth >= 6 {
                    return Err(SectionError::TooDeep);
                }
                walk(children, depth + 1, parent_optional || *optional, buckets)?;
            }
        }
    }
    Ok(())
}

pub fn summarize(items: &[Item]) -> Result<Summary, SectionError> {
    let mut buckets = [Quote::default(), Quote::default()];
    walk(items, 0, false, &mut buckets)?;
    let totals = |quote: &Quote| match quote.totals() {
        Err(QuoteError::Empty) => Ok(Totals {
            net_cents: 0,
            vat_cents: 0,
            total_cents: 0,
        }),
        other => other,
    };
    Ok(Summary {
        included: totals(&buckets[0])?,
        optional: totals(&buckets[1])?,
    })
}
