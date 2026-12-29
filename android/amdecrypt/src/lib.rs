//! Apple Music (AM) FairPlay SAMPLE-AES decryption for LX Music Mobile.
//!
//! Vendored, MIT-licensed sources:
//! * `rounds*`, `template`, `pool` — Temari (https://github.com/WorldObservationLog/Temari)
//! * `bmff`, `defrag` — Rinha-for-Android (https://github.com/WorldObservationLog/Rinha-for-Android)
//!
//! `decrypt` is the local glue plus `jni` bridge used by `AmDecryptModule.java`.

mod bmff;
mod decrypt;
mod defrag;
mod errors;
mod pool;
mod progressive;
mod rounds;
mod rounds_gen;
mod template;

pub mod jni;

pub use decrypt::decrypt_to_progressive;
pub use progressive::{alac_to_flac, probe_codec, sanitize_progressive};
pub use template::template_from_json;
