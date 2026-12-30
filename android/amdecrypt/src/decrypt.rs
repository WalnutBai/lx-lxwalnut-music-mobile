//! Apple Music fMP4 decryption glue.
//!
//! The container walking / sanitizing code is ported from `Rinha-for-Android`
//! (`native/rinha/src/fmp4.rs`, MIT) and reuses its BMFF helpers. The per-sample
//! cipher is replaced by Temari templates (also MIT): Apple Music's SAMPLE-AES
//! payload is decrypted sample-by-sample with the key-server template that
//! belongs to the sample description (1 = prefetch, 2 = song content key).
//!
//! After decryption the fragmented MP4 is converted into a progressive
//! (`ftyp` + `moov` + `mdat`) MP4 so the Android player can seek in it.

use std::collections::HashMap;

use crate::bmff::{
    self, audio_sample_entry_head, be32, FourCC, Reader, Span, Tfhd, Trex, Trun, TRUN_DATA_OFFSET,
};
use crate::defrag::{defragment, DefragOptions};
use crate::errors::RinhaError;
use crate::rounds::{decrypt_par, Template};

/// PIFF sample encryption box UUID (`a2394f52-5a9b-4f14-a244-6c427c648df4`).
const PIFF_SENC: [u8; 16] = [
    0xa2, 0x39, 0x4f, 0x52, 0x5a, 0x9b, 0x4f, 0x14, 0xa2, 0x44, 0x6c, 0x42, 0x7c, 0x64, 0x8d, 0xf4,
];

/// Header metadata for an ISO BMFF box.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct BoxHeader {
    offset: usize,
    size: usize,
    typ: [u8; 4],
}

#[derive(Clone, Debug)]
struct SampleEntry {
    typ: [u8; 4],
    offset: usize,
    format: Option<[u8; 4]>,
}

#[derive(Clone, Copy, Debug)]
struct SampleRef {
    offset: usize,
    size: usize,
    sample_description_index: u32,
}

#[derive(Clone, Debug, Default)]
struct Tenc {
    iv_size: u8,
    constant_iv: Vec<u8>,
}

impl Tenc {
    fn parse(payload: &[u8]) -> Result<Tenc, RinhaError> {
        let mut r = Reader::new(payload);
        let version = r.u8()?;
        r.take(4)?; // flags (3), reserved (1)
        let _pattern = r.u8()?;
        let _protected = r.u8()?;
        let mut t = Tenc::default();
        t.iv_size = r.u8()?;
        r.take(16)?; // KID
        if version > 0 {
            let n = r.u8()? as usize;
            if n > 0 {
                t.constant_iv = r.take(n.min(r.left()))?.to_vec();
            }
        }
        Ok(t)
    }
}

#[derive(Clone, Debug)]
struct EntryInfo {
    public: SampleEntry,
    sinf: Option<Span>,
}

struct TrafPlan {
    track_id: u32,
    sdi: u32,
    samples: Vec<SampleRef>,
    /// `true` when the fragment carries a sample encryption box.
    encrypted: bool,
    free_boxes: Vec<usize>,
}

struct ParsedFmp4 {
    entries: Vec<EntryInfo>,
    tracks: HashMap<u32, Vec<EntryInfo>>,
    trafs: Vec<TrafPlan>,
    moov_free_boxes: Vec<usize>,
    moof_free_boxes: Vec<usize>,
}

fn u32_be(d: &[u8], offset: usize) -> Result<u32, RinhaError> {
    if offset + 4 > d.len() {
        return Err(RinhaError::Fmp4Error(format!(
            "Unexpected EOF reading u32 at offset {offset}"
        )));
    }
    Ok(u32::from_be_bytes(d[offset..offset + 4].try_into().unwrap()))
}

/// Find a nested box within a range given a sequence of box types.
fn find_box(buf: &[u8], start: usize, end: usize, path: &[[u8; 4]]) -> Option<BoxHeader> {
    if path.is_empty() || end > buf.len() {
        return None;
    }
    let target = path[0];
    let mut q = start;
    while q + 8 <= end {
        let size_raw = u32_be(buf, q).ok()? as usize;
        let actual_size = if size_raw == 0 {
            end - q
        } else if size_raw == 1 {
            if q + 16 > end {
                return None;
            }
            u64::from_be_bytes(buf[q + 8..q + 16].try_into().ok()?) as usize
        } else {
            size_raw
        };
        if actual_size < 8 || q + actual_size > end {
            return None;
        }
        let typ: [u8; 4] = buf[q + 4..q + 8].try_into().ok()?;
        if typ == target {
            if path.len() == 1 {
                return Some(BoxHeader { offset: q, size: actual_size, typ });
            }
            let header_len = if size_raw == 1 { 16 } else { 8 };
            return find_box(buf, q + header_len, q + actual_size, &path[1..]);
        }
        q += actual_size;
    }
    None
}

fn is_piff_senc(kind: &FourCC, payload: &[u8]) -> bool {
    kind == b"uuid" && payload.get(..16) == Some(&PIFF_SENC[..])
}

/// `saiz`, `saio`, `senc` (plain or PIFF) and `seig`/`seam` sample groups.
fn is_encryption_box(kind: &FourCC, payload: &[u8]) -> bool {
    matches!(kind, b"saiz" | b"saio" | b"senc")
        || is_piff_senc(kind, payload)
        || (matches!(kind, b"sbgp" | b"sgpd")
            && matches!(payload.get(4..8), Some(b"seig") | Some(b"seam")))
}

fn parse_stsd_entries(d: &[u8], stsd: &Span) -> Result<Vec<EntryInfo>, RinhaError> {
    let payload = stsd.payload();
    if payload.len() < 8 {
        return Err(RinhaError::Fmp4Error("truncated stsd box".into()));
    }
    let count = be32(d, payload.start + 4) as usize;
    let entry_spans = bmff::spans(d, payload.start + 8, payload.end)?;
    if entry_spans.len() < count {
        return Err(RinhaError::Fmp4Error("truncated stsd entries".into()));
    }
    let mut entries = Vec::with_capacity(count);
    for span in entry_spans.into_iter().take(count) {
        let entry_payload = &d[span.payload()];
        let head = if &span.kind == b"encv" {
            78
        } else {
            audio_sample_entry_head(entry_payload)
        };
        let mut format = None;
        let mut sinf_span = None;

        if entry_payload.len() >= head {
            let child_start = span.start + span.header + head;
            if let Ok(children) = bmff::spans(d, child_start, span.end) {
                if let Some(sinf) = children.into_iter().find(|c| &c.kind == b"sinf") {
                    sinf_span = Some(sinf);
                    if let Ok(sinf_children) = bmff::spans(d, sinf.start + sinf.header, sinf.end) {
                        for sc in sinf_children {
                            let sp = &d[sc.payload()];
                            if &sc.kind == b"frma" && sp.len() >= 4 {
                                format = Some(sp[..4].try_into().unwrap());
                            }
                            if &sc.kind == b"schi" {
                                if let Ok(schi_children) = bmff::spans(d, sc.start + sc.header, sc.end) {
                                    if let Some(t) = schi_children.into_iter().find(|c| &c.kind == b"tenc") {
                                        // Validate the tenc payload; its values are not needed by Temari.
                                        Tenc::parse(&d[t.payload()])?;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        entries.push(EntryInfo {
            public: SampleEntry { typ: span.kind, offset: span.start, format },
            sinf: sinf_span,
        });
    }
    Ok(entries)
}

fn parse_fmp4_internal(d: &[u8]) -> Result<ParsedFmp4, RinhaError> {
    let top = bmff::spans(d, 0, d.len())?;
    let moov = top
        .iter()
        .find(|b| &b.kind == b"moov")
        .ok_or_else(|| RinhaError::Fmp4Error("Missing 'moov' box in fMP4".into()))?;

    let moov_children = bmff::spans(d, moov.start + moov.header, moov.end)?;
    let mut moov_free_boxes = Vec::new();
    let mut trexs: HashMap<u32, Trex> = HashMap::new();
    let mut tracks: HashMap<u32, Vec<EntryInfo>> = HashMap::new();
    let mut all_entries = Vec::new();

    for child in &moov_children {
        match &child.kind {
            b"pssh" => moov_free_boxes.push(child.start),
            b"mvex" => {
                for mc in bmff::spans(d, child.start + child.header, child.end)? {
                    if &mc.kind == b"trex" {
                        let trex = Trex::parse_bytes(&d[mc.payload()])?;
                        trexs.insert(trex.track_id, trex);
                    }
                }
            }
            b"trak" => {
                let trak_children = bmff::spans(d, child.start + child.header, child.end)?;
                let track_id = if let Some(tkhd) = trak_children.iter().find(|c| &c.kind == b"tkhd") {
                    let b = &d[tkhd.payload()];
                    let at = if b.first() == Some(&1) { 20 } else { 12 };
                    if b.len() < at + 4 {
                        return Err(RinhaError::Fmp4Error("truncated tkhd".into()));
                    }
                    bmff::be32(b, at)
                } else {
                    1
                };
                if let Some(stsd_hdr) =
                    find_box(d, child.start + child.header, child.end, &[*b"mdia", *b"minf", *b"stbl", *b"stsd"])
                {
                    let stsd_span = bmff::header(d, stsd_hdr.offset, stsd_hdr.offset + stsd_hdr.size)?;
                    let entries = parse_stsd_entries(d, &stsd_span)?;
                    if all_entries.is_empty() {
                        all_entries = entries.clone();
                    }
                    tracks.insert(track_id, entries);
                }
            }
            _ => {}
        }
    }

    if all_entries.is_empty() {
        return Err(RinhaError::Fmp4Error(
            "Missing 'stsd' box in moov/trak/mdia/minf/stbl".into(),
        ));
    }

    let mut trafs = Vec::new();
    let mut moof_free_boxes = Vec::new();

    for moof in top.iter().filter(|b| &b.kind == b"moof") {
        let moof_children = bmff::spans(d, moof.start + moof.header, moof.end)?;
        for child in &moof_children {
            match &child.kind {
                b"pssh" => moof_free_boxes.push(child.start),
                b"traf" => {
                    let traf_children = bmff::spans(d, child.start + child.header, child.end)?;
                    let tfhd_span = traf_children.iter().find(|c| &c.kind == b"tfhd").ok_or_else(|| {
                        RinhaError::Fmp4Error(format!("Missing 'tfhd' box in traf at moof@{}", moof.start))
                    })?;
                    let tfhd = Tfhd::parse_bytes(&d[tfhd_span.payload()])?;
                    let trex = trexs.get(&tfhd.track_id);
                    let sdi = tfhd.description.or(trex.map(|t| t.description)).unwrap_or(1);

                    let mut encrypted = false;
                    let mut free_boxes = Vec::new();
                    for tc in &traf_children {
                        let tp = &d[tc.payload()];
                        if &tc.kind == b"senc" || is_piff_senc(&tc.kind, tp) {
                            encrypted = true;
                        }
                        if is_encryption_box(&tc.kind, tp) {
                            free_boxes.push(tc.start);
                        }
                    }

                    let base = tfhd.base_data_offset.unwrap_or(moof.start as u64);
                    let mut next_data = base as i64;
                    let mut samples = Vec::new();
                    let mut has_trun = false;

                    for tc in traf_children.iter().filter(|c| &c.kind == b"trun") {
                        has_trun = true;
                        let mut trun = Trun::parse_bytes(&d[tc.payload()])?;
                        trun.fill_defaults(&tfhd, trex);
                        let start = if trun.has(TRUN_DATA_OFFSET) {
                            (base as i64).checked_add(trun.data_offset as i64).ok_or_else(|| {
                                RinhaError::Fmp4Error("trun data_offset overflows i64".into())
                            })?
                        } else {
                            next_data
                        };
                        if start < 0 {
                            return Err(RinhaError::Fmp4Error(format!(
                                "trun data_offset points before start of file ({start})"
                            )));
                        }
                        let mut cur = start as usize;
                        for s in &trun.samples {
                            let sz = s.size as usize;
                            let end = cur
                                .checked_add(sz)
                                .ok_or_else(|| RinhaError::Fmp4Error("sample offset overflows usize".into()))?;
                            if end > d.len() {
                                return Err(RinhaError::Fmp4Error(
                                    "sample table runs past the end of the file".into(),
                                ));
                            }
                            samples.push(SampleRef { offset: cur, size: sz, sample_description_index: sdi });
                            cur = end;
                        }
                        next_data = cur as i64;
                    }
                    if !has_trun {
                        return Err(RinhaError::Fmp4Error(format!(
                            "Missing 'trun' box in traf at moof@{}",
                            moof.start
                        )));
                    }

                    trafs.push(TrafPlan {
                        track_id: tfhd.track_id,
                        sdi,
                        samples,
                        encrypted,
                        free_boxes,
                    });
                }
                _ => {}
            }
        }
    }

    Ok(ParsedFmp4 { entries: all_entries, tracks, trafs, moov_free_boxes, moof_free_boxes })
}

fn entry_for<'a>(parsed: &'a ParsedFmp4, traf: &TrafPlan) -> Option<&'a EntryInfo> {
    let entries = parsed.tracks.get(&traf.track_id).unwrap_or(&parsed.entries);
    entries
        .get(traf.sdi.saturating_sub(1) as usize)
        .or_else(|| entries.first())
}

/// Decrypt every sample of an Apple Music fMP4 in place and convert it to a
/// progressive MP4. `prefetch` belongs to sample description 1, `song` to the
/// rest (single-entry tracks use `song` for everything).
pub fn decrypt_to_progressive(
    data: &mut [u8],
    prefetch: &Template,
    song: &Template,
) -> Result<Vec<u8>, RinhaError> {
    let parsed = parse_fmp4_internal(data)?;

    let mut decrypt_jobs: Vec<(usize, usize, bool)> = Vec::new();
    for traf in &parsed.trafs {
        if traf.samples.is_empty() {
            continue;
        }
        let entry = entry_for(&parsed, traf);
        let is_encrypted = entry.map(|e| &e.public.typ == b"enca").unwrap_or(false);
        if is_encrypted && !traf.encrypted {
            return Err(RinhaError::Fmp4Error(
                "encrypted track has no sample encryption box (senc)".into(),
            ));
        }
        if !is_encrypted || !traf.encrypted {
            continue;
        }
        let entries = parsed.tracks.get(&traf.track_id).unwrap_or(&parsed.entries);
        // Apple Music stores the prefetch key entry first and the song key entry
        // second. Only the first fragment references entry 1.
        let use_prefetch = entries.len() >= 2 && traf.sdi == 1;
        for s in &traf.samples {
            decrypt_jobs.push((s.offset, s.size, use_prefetch));
        }
    }

    // Batch parallel decryption per template while keeping memory bounded.
    for (want_prefetch, tmpl) in [(true, prefetch), (false, song)] {
        let jobs: Vec<(usize, usize)> = decrypt_jobs
            .iter()
            .filter(|(_, _, p)| *p == want_prefetch)
            .map(|(o, s, _)| (*o, *s))
            .collect();
        for chunk in jobs.chunks(64) {
            let plain = {
                let refs: Vec<&[u8]> = chunk.iter().map(|(o, s)| &data[*o..*o + *s]).collect();
                decrypt_par(tmpl, &refs)
            };
            for ((off, size), plain) in chunk.iter().zip(plain) {
                if plain.len() != *size {
                    return Err(RinhaError::Fmp4Error("decrypted sample length mismatch".into()));
                }
                data[*off..*off + *size].copy_from_slice(&plain);
            }
        }
    }

    // Rewrite DRM metadata in place (length-preserving):
    // - enca -> original codec from frma (alac / ec-3 / ac-3 / mp4a ...)
    // - sinf -> free with body zeroed
    // - moov/moof pssh and traf senc/saiz/saio/seig/seam -> free
    for entries in parsed.tracks.values() {
        for e in entries {
            if &e.public.typ == b"enca" {
                let target_fmt = e.public.format.ok_or_else(|| {
                    RinhaError::Fmp4Error("encrypted sample entry has no sinf/frma box".into())
                })?;
                data[e.public.offset + 4..e.public.offset + 8].copy_from_slice(&target_fmt);
                if let Some(sinf) = e.sinf {
                    data[sinf.start + 4..sinf.start + 8].copy_from_slice(b"free");
                    data[sinf.payload()].fill(0);
                }
            }
        }
    }
    let mut freed = Vec::new();
    freed.extend_from_slice(&parsed.moov_free_boxes);
    freed.extend_from_slice(&parsed.moof_free_boxes);
    for traf in &parsed.trafs {
        freed.extend_from_slice(&traf.free_boxes);
    }
    for at in freed {
        data[at + 4..at + 8].copy_from_slice(b"free");
    }

    let (mp4, _stats) = defragment(data, &DefragOptions::default())?;
    Ok(mp4)
}
