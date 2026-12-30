//! Minimal error type shared by the vendored BMFF / defrag modules.
//!
//! The originals use a larger enum; only `Fmp4Error` and `Io` are needed here.

use std::fmt;

#[derive(Debug)]
pub enum RinhaError {
    Fmp4Error(String),
    Io(std::io::Error),
}

impl fmt::Display for RinhaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RinhaError::Fmp4Error(m) => write!(f, "{m}"),
            RinhaError::Io(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for RinhaError {}

impl From<std::io::Error> for RinhaError {
    fn from(e: std::io::Error) -> Self {
        RinhaError::Io(e)
    }
}

pub type Result<T> = std::result::Result<T, RinhaError>;
