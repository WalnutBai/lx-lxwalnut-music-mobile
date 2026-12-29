//! JNI entry points for `com.lxwalnut.music.mobile.amdecrypt.AmDecryptModule`.
//!
//! Two calls:
//! * `nativeProbeAmFile(path)`  -> codec string (`aac` / `alac` / `ec3` / ...)
//! * `nativeProcessAmFile(input, output, prefetchJson, songJson)`
//!   - fragmented MP4: decrypt samples, rebuild a progressive MP4
//!   - progressive m4p (wrapper-lite): rename `drms` -> real codec, free `sinf`
//!   - ALAC output (either kind): software-decode and re-encode as FLAC

use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Mutex;

use jni::objects::{JClass, JString};
use jni::sys::jint;
use jni::JNIEnv;

use crate::bmff;
use crate::decrypt::decrypt_to_progressive;
use crate::progressive::{alac_to_flac, probe_codec, sanitize_progressive};
use crate::template::template_from_json;

static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);

fn remember_error(msg: impl Into<String>) -> jint {
    if let Ok(mut slot) = LAST_ERROR.lock() {
        *slot = Some(msg.into());
    }
    1
}

fn java_string(env: &mut JNIEnv, value: &JString) -> Result<String, String> {
    env.get_string(value)
        .map(|s| s.into())
        .map_err(|e| format!("invalid Java string: {e}"))
}

fn is_fragmented(data: &[u8]) -> bool {
    bmff::spans(data, 0, data.len())
        .map(|list| list.iter().any(|s| &s.kind == b"moof"))
        .unwrap_or(false)
}

fn public_codec(codec: &str) -> String {
    match codec {
        "mp4a" | "aac " | "aach" => "aac".into(),
        "alac" => "alac".into(),
        "ec-3" | "ac-3" | "ec3" => "ec3".into(),
        other => other.into(),
    }
}

#[no_mangle]
pub extern "system" fn Java_com_lxwalnut_music_mobile_amdecrypt_AmDecryptModule_nativeGetLastError(
    env: JNIEnv,
    _class: JClass,
) -> jni::sys::jstring {
    let msg = LAST_ERROR
        .lock()
        .ok()
        .and_then(|mut slot| slot.take())
        .unwrap_or_default();
    env.new_string(msg)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_lxwalnut_music_mobile_amdecrypt_AmDecryptModule_nativeProbeAmFile(
    mut env: JNIEnv,
    _class: JClass,
    input: JString,
) -> jni::sys::jstring {
    let result = catch_unwind(AssertUnwindSafe(|| -> Result<String, String> {
        let input = java_string(&mut env, &input)?;
        let data = fs::read(&input).map_err(|e| format!("read input failed: {e}"))?;
        let codec = probe_codec(&data).map_err(|e| e.to_string())?;
        let kind = if is_fragmented(&data) { "fmp4" } else { "prog" };
        Ok(format!("{kind}:{}", public_codec(&codec)))
    }));
    let codec = match result {
        Ok(Ok(codec)) => codec,
        Ok(Err(e)) => {
            if let Ok(mut slot) = LAST_ERROR.lock() {
                *slot = Some(e);
            }
            String::new()
        }
        Err(_) => String::new(),
    };
    env.new_string(codec)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_com_lxwalnut_music_mobile_amdecrypt_AmDecryptModule_nativeProcessAmFile(
    mut env: JNIEnv,
    _class: JClass,
    input: JString,
    output: JString,
    prefetch_json: JString,
    song_json: JString,
) -> jint {
    let result = catch_unwind(AssertUnwindSafe(|| -> Result<(), String> {
        let input = java_string(&mut env, &input)?;
        let output = java_string(&mut env, &output)?;
        let prefetch_json = java_string(&mut env, &prefetch_json).unwrap_or_default();
        let song_json = java_string(&mut env, &song_json).unwrap_or_default();

        let mut data = fs::read(&input).map_err(|e| format!("read input failed: {e}"))?;

        if is_fragmented(&data) {
            if prefetch_json.trim().is_empty() || song_json.trim().is_empty() {
                return Err("fragmented MP4 needs decryption templates".into());
            }
            let prefetch = template_from_json(&prefetch_json)
                .map_err(|e| format!("prefetch template invalid: {e}"))?;
            let song =
                template_from_json(&song_json).map_err(|e| format!("song template invalid: {e}"))?;
            let mp4 = decrypt_to_progressive(&mut data, &prefetch, &song).map_err(|e| e.to_string())?;
            drop(data);
            let codec = probe_codec(&mp4).map_err(|e| e.to_string())?;
            if codec == "alac" {
                let flac = alac_to_flac(&mp4).map_err(|e| e.to_string())?;
                write_atomically(&output, &flac)?;
            } else {
                write_atomically(&output, &mp4)?;
            }
            return Ok(());
        }

        // Progressive m4p (wrapper-lite): usually plaintext samples behind a
        // `drms` sample entry. ALAC is decoded to FLAC, everything else is
        // rewritten to its real sample-entry codec in place.
        let codec = probe_codec(&data).map_err(|e| e.to_string())?;
        if codec == "alac" {
            let flac = alac_to_flac(&data).map_err(|e| e.to_string())?;
            write_atomically(&output, &flac)?;
            return Ok(());
        }
        sanitize_progressive(&mut data).map_err(|e| e.to_string())?;
        write_atomically(&output, &data)?;
        Ok(())
    }));

    match result {
        Ok(Ok(())) => 0,
        Ok(Err(e)) => remember_error(e),
        Err(_) => remember_error("native process panicked"),
    }
}

fn write_atomically(output: &str, bytes: &[u8]) -> Result<(), String> {
    let tmp = format!("{output}.tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("write output failed: {e}"))?;
    fs::rename(&tmp, output).map_err(|e| format!("rename output failed: {e}"))
}
