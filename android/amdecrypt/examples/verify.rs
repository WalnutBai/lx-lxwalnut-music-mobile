//! Host-side smoke test.
//!
//! Usage:
//!   verify <in> <out> [prefetch.json song.json]
//!
//! Without templates it handles progressive files (sanitize `drms`, ALAC->FLAC);
//! with templates it decrypts a fragmented MP4.

use std::fs;

fn extract_data(json: &str) -> Option<&str> {
    let key = "\"data\"";
    let i = json.find(key)?;
    let mut j = i + key.len();
    let bytes = json.as_bytes();
    while j < bytes.len() && bytes[j] != b':' {
        j += 1;
    }
    j += 1;
    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
        j += 1;
    }
    let start = if bytes.get(j) == Some(&b'{') { j } else { json[j..].find('{')? + j };
    let mut depth = 0usize;
    let mut in_str = false;
    let mut esc = false;
    for (k, &b) in bytes.iter().enumerate().skip(start) {
        if in_str {
            if esc {
                esc = false;
            } else if b == b'\\' {
                esc = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return json.get(start..=k);
                }
            }
            _ => {}
        }
    }
    None
}

fn field(obj: &str, name: &str) -> Option<String> {
    let pat = format!("\"{name}\"");
    let i = obj.find(&pat)?;
    let bytes = obj.as_bytes();
    let mut j = i + pat.len();
    while j < bytes.len() && bytes[j] != b':' {
        j += 1;
    }
    j += 1;
    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
        j += 1;
    }
    if bytes.get(j) != Some(&b'"') {
        return None;
    }
    j += 1;
    let mut out = String::new();
    while j < bytes.len() {
        match bytes[j] {
            b'\\' => {
                out.push(bytes[j] as char);
                if let Some(&next) = bytes.get(j + 1) {
                    out.push(next as char);
                }
                j += 2;
            }
            b'"' => return Some(out),
            b => {
                out.push(b as char);
                j += 1;
            }
        }
    }
    None
}

fn flat_template(path: &str) -> String {
    let raw = fs::read_to_string(path).expect("read template");
    let obj = extract_data(&raw).unwrap_or(&raw);
    let mut parts = Vec::new();
    for key in ["ctx", "state", "rcx", "rax", "rdx", "r9", "rbp"] {
        if let Some(v) = field(obj, key) {
            parts.push(format!("\"{key}\":\"{v}\""));
        }
    }
    format!("{{{}}}", parts.join(","))
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--probe" {
        let data = fs::read(&args[2]).expect("read input");
        println!("{}", amdecrypt::probe_codec(&data).expect("probe"));
        return;
    }
    if args.len() != 3 && args.len() != 5 {
        eprintln!("usage: verify <in> <out> [prefetch.json song.json]");
        std::process::exit(2);
    }
    let started = std::time::Instant::now();
    let mut data = fs::read(&args[1]).expect("read input");

    if args.len() == 5 {
        let prefetch =
            amdecrypt::template_from_json(&flat_template(&args[3])).expect("prefetch template");
        let song = amdecrypt::template_from_json(&flat_template(&args[4])).expect("song template");
        let mp4 = amdecrypt::decrypt_to_progressive(&mut data, &prefetch, &song).expect("decrypt");
        let codec = amdecrypt::probe_codec(&mp4).expect("probe");
        if codec == "alac" {
            let flac = amdecrypt::alac_to_flac(&mp4).expect("alac->flac");
            fs::write(&args[2], &flac).expect("write");
            println!("ok fragmented alac->flac bytes={} elapsed={}ms", flac.len(), started.elapsed().as_millis());
        } else {
            fs::write(&args[2], &mp4).expect("write");
            println!("ok fragmented codec={codec} bytes={} elapsed={}ms", mp4.len(), started.elapsed().as_millis());
        }
        return;
    }

    let codec = amdecrypt::probe_codec(&data).expect("probe");
    if codec == "alac" {
        let flac = amdecrypt::alac_to_flac(&data).expect("alac->flac");
        fs::write(&args[2], &flac).expect("write");
        println!("ok progressive alac->flac bytes={} elapsed={}ms", flac.len(), started.elapsed().as_millis());
    } else {
        let codec = amdecrypt::sanitize_progressive(&mut data).expect("sanitize");
        fs::write(&args[2], &data).expect("write");
        println!("ok progressive codec={codec} bytes={} elapsed={}ms", data.len(), started.elapsed().as_millis());
    }
}
