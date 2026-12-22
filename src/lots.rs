//! Décomposition d'un devis en tranches, phases et lots. Indices à partir de zéro.

use crate::{Line, Quote, QuoteError, Totals};
use std::fmt;

#[derive(Debug, Clone, Default)]
pub struct Project {
    pub tranches: Vec<Tranche>,
}

#[derive(Debug, Clone, Default)]
pub struct Tranche {
    pub phases: Vec<Phase>,
}

#[derive(Debug, Clone, Default)]
pub struct Phase {
    pub lots: Vec<Lot>,
}

#[derive(Debug, Clone, Default)]
pub struct Lot {
    pub lines: Vec<Line>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectError {
    UnknownTranche(usize),
    UnknownPhase(usize),
    Quote(QuoteError),
}

impl fmt::Display for ProjectError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownTranche(i) => write!(f, "tranche inconnue ({i})"),
            Self::UnknownPhase(i) => write!(f, "phase inconnue ({i})"),
            Self::Quote(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for ProjectError {}

impl Tranche {
    fn add_to(&self, quote: &mut Quote) -> Result<(), ProjectError> {
        for phase in &self.phases {
            for lot in &phase.lots {
                for &line in &lot.lines {
                    quote.add_line(line).map_err(ProjectError::Quote)?;
                }
            }
        }
        Ok(())
    }
}

impl Project {
    fn tranche(&self, index: usize) -> Result<&Tranche, ProjectError> {
        self.tranches
            .get(index)
            .ok_or(ProjectError::UnknownTranche(index))
    }

    /// Ajoute la phase en fin de tranche cible. Dans la même tranche, conserve sa place.
    pub fn move_phase(&mut self, from: usize, phase: usize, to: usize) -> Result<(), ProjectError> {
        if phase >= self.tranche(from)?.phases.len() {
            return Err(ProjectError::UnknownPhase(phase));
        }
        self.tranche(to)?;
        if from != to {
            let moved = self.tranches[from].phases.remove(phase);
            self.tranches[to].phases.push(moved);
        }
        Ok(())
    }

    /// Sous-total HT en centimes. Une tranche sans ligne vaut zéro.
    pub fn subtotal(&self, tranche: usize) -> Result<u64, ProjectError> {
        let mut quote = Quote::default();
        self.tranche(tranche)?.add_to(&mut quote)?;
        quote
            .net_by_vat
            .values()
            .copied()
            .try_fold(0_u64, u64::checked_add)
            .ok_or(ProjectError::Quote(QuoteError::Overflow))
    }

    /// Calcule la TVA par taux sur le projet entier. Les tranches ne changent
    /// pas les arrondis. Comme un devis, un projet sans aucune ligne est refusé.
    pub fn totals(&self) -> Result<Totals, ProjectError> {
        let mut quote = Quote::default();
        for tranche in &self.tranches {
            tranche.add_to(&mut quote)?;
        }
        quote.totals().map_err(ProjectError::Quote)
    }
}
