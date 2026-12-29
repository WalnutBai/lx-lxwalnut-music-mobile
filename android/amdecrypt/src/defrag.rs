//! Converts a (decrypted) fragmented MP4 into a progressive MP4: `ftyp`, `moov`, `mdat`.
//!
//! Ported from `crates/am-media/src/defrag.rs` of am-hook, which in turn follows
//! `DefragmentMP4` of apple-music-downloader. Metadata is decoded into memory; sample data is
//! copied from the input without decoding. The output follows the song layout:
//!
//! - a tag-compatible `ftyp` (`M4A `, compatible `M4A `, `mp42`, `isom`, `iso5`);
//! - `moov` with a rebuilt sample table (`stts`, `stsc`, `stsz`, `stco` / `co64`), no `mvex`, and
//!   an empty `udta/meta/hdlr/ilst` ready for tags;
//! - one chunk per source `trun`, tracks one after another, in one or more `mdat` boxes.
//!
//! Optionally the missing ALAC end tag of decrypted packets is repaired while the samples are
//! copied (see [`crate::alac`]); the repair never changes a sample's length.

use std::collections::HashMap;

use crate::bmff::{
    self, audio_sample_entry_head, bail, be32, err, put32, put64, sgpd_grouping_type, version_flags, Atom, Body,
    Context, FourCC, Result, Sample, Sbgp, Tfhd, Trex, Trun, TRUN_DATA_OFFSET,
};

pub(crate) const MDAT_HEADER: u64 = 8;
/// Keeps every output mdat within int32, the widest box size common tag writers parse.
const MAX_MDAT_PAYLOAD: u64 = (1 << 31) - 1 - MDAT_HEADER;
/// Largest chunk offset written with 32-bit `stco`. The headroom leaves room for tag writers
/// to insert tags and cover art before `mdat`.
const STCO_OFFSET_LIMIT: u64 = u32::MAX as u64 - (64 << 20);

/// Options for [`defragment`].
#[derive(Clone, Debug)]
pub struct DefragOptions {
    pub major_brand: FourCC,
    pub minor_version: u32,
    pub compatible_brands: Vec<FourCC>,
    /// iTunes metadata items (the payload of `moov.udta.meta.ilst`, concatenated item
    /// boxes). Empty by default: the `ilst` box is still created so tags can be added
    /// later without restructuring the file. When not empty it replaces any `ilst` of the
    /// source, so tags are part of `moov` before chunk offsets are computed.
    pub ilst: Vec<u8>,
}

impl Default for DefragOptions {
    fn default() -> Self {
        DefragOptions {
            major_brand: *b"M4A ",
            minor_version: 1,
            compatible_brands: vec![*b"M4A ", *b"mp42", *b"isom", *b"iso5"],
            ilst: Vec::new(),
        }
    }
}

impl DefragOptions {
    /// Sets the `moov.udta.meta.ilst` payload (concatenated item boxes).
    pub fn with_ilst(mut self, ilst: Vec<u8>) -> Self {
        self.ilst = ilst;
        self
    }

    pub(crate) fn ftyp(&self) -> Atom {
        let mut b = self.major_brand.to_vec();
        b.extend_from_slice(&self.minor_version.to_be_bytes());
        self.compatible_brands.iter().for_each(|x| b.extend_from_slice(x));
        Atom::data(b"ftyp", b)
    }
}

/// What a conversion did.
#[derive(Clone, Debug, Default)]
pub struct DefragStats {
    pub tracks: usize,
    pub samples: usize,
    pub chunks: usize,
    pub output_size: u64,
}

pub(crate) struct Mdat {
    pub(crate) start: u64,
    pub(crate) header: u64,
    pub(crate) size: u64,
}

impl Mdat {
    pub(crate) fn payload_start(&self) -> u64 {
        self.start + self.header
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Chunk {
    pub(crate) mdat: usize,
    pub(crate) offset: u64,
    pub(crate) size: u64,
    pub(crate) samples: u32,
    /// Index of the chunk's first sample in `Track::samples`.
    pub(crate) first: usize,
    pub(crate) description: u32,
}

pub(crate) struct GroupRun {
    pub(crate) grouping_type: FourCC,
    pub(crate) version: u8,
    pub(crate) flags: u32,
    pub(crate) parameter: u32,
    pub(crate) count: u32,
    pub(crate) index: u32,
}

pub(crate) struct Track {
    pub(crate) id: u32,
    pub(crate) samples: Vec<Sample>,
    pub(crate) chunks: Vec<Chunk>,
    pub(crate) groups: Vec<GroupRun>,
    pub(crate) duration: u64,
}

struct Fragment {
    moof: Atom,
    start: u64,
    mdat: usize,
}

struct Parsed {
    ftyp: bool,
    moov: Option<Atom>,
    fragments: Vec<Fragment>,
    mdats: Vec<Mdat>,
}

fn parse_file(data: &[u8]) -> Result<Parsed> {
    let mut p = Parsed { ftyp: false, moov: None, fragments: Vec::new(), mdats: Vec::new() };
    let mut pending: Option<(Atom, u64)> = None;
    let mut pos = 0usize;
    while pos < data.len() {
        let span = bmff::header(data, pos, data.len())?;
        match &span.kind {
            b"ftyp" => p.ftyp = true,
            b"moov" => p.moov = Some(Atom::from_span(data, &span)?),
            b"moof" => {
                if pending.is_some() {
                    bail!("fragment has no mdat");
                }
                pending = Some((Atom::from_span(data, &span)?, pos as u64));
            }
            b"mdat" => {
                p.mdats.push(Mdat { start: pos as u64, header: span.header as u64, size: (span.end - pos) as u64 });
                if let Some((moof, start)) = pending.take() {
                    p.fragments.push(Fragment { moof, start, mdat: p.mdats.len() - 1 });
                }
            }
            _ => {}
        }
        pos = span.end;
    }
    if pending.is_some() {
        bail!("fragment has no mdat");
    }
    Ok(p)
}

/// Converts the decrypted fragmented MP4 in `input` into a progressive MP4.
pub fn defragment(input: &[u8], options: &DefragOptions) -> Result<(Vec<u8>, DefragStats)> {
    let parsed = parse_file(input).context("decode fragmented MP4")?;
    if parsed.fragments.is_empty() {
        bail!("input is not a fragmented MP4");
    }
    if !parsed.ftyp {
        bail!("input has no ftyp");
    }
    let mut moov = parsed.moov.ok_or_else(|| err("fragmented MP4 has no initialization moov"))?;
    if moov.child(b"mvhd").is_none() {
        bail!("moov has no mvhd");
    }
    if moov.child(b"trak").is_none() {
        bail!("moov has no tracks");
    }
    if moov.child(b"mvex").is_none() {
        bail!("fragmented MP4 has no mvex");
    }

    let tracks = collect_tracks(&moov, &parsed.fragments, &parsed.mdats).context("collect fragmented samples")?;
    validate_source_ranges(&tracks).context("validate source ranges")?;
    build_progressive_moov(&mut moov, &tracks).context("build progressive moov")?;
    moov.children_mut().retain(|c| !matches!(&c.kind, b"mvex" | b"pssh" | b"free" | b"skip"));
    let ftyp = options.ftyp();
    ensure_tag_metadata(&mut moov, &options.ilst).context("write tags")?;

    let order = write_order(&tracks);
    let mdat_sizes = plan_mdats(&tracks, &order).context("plan output mdat boxes")?;
    install_chunk_offsets(ftyp.size(), &mut moov, &tracks, &order).context("calculate output chunk offsets")?;

    let mut out = Vec::with_capacity(
        (ftyp.size() + moov.size() + mdat_sizes.iter().map(|s| s + MDAT_HEADER).sum::<u64>()) as usize,
    );
    ftyp.encode(&mut out);
    moov.encode(&mut out);
    let repaired = write_mdats(&mut out, input, &tracks, &parsed.mdats, &order, &mdat_sizes)
        .context("write progressive MP4")?;

    let stats = DefragStats {
        tracks: tracks.len(),
        samples: tracks.iter().map(|t| t.samples.len()).sum(),
        chunks: tracks.iter().map(|t| t.chunks.len()).sum(),
        output_size: out.len() as u64,
    };
    let _ = repaired;
    Ok((out, stats))
}

pub(crate) fn tkhd_track_id(trak: &Atom) -> Result<u32> {
    let tkhd = trak.child(b"tkhd").ok_or_else(|| err("trak has no tkhd"))?;
    let b = tkhd.bytes();
    let at = if tkhd.version() == 1 { 20 } else { 12 };
    if b.len() < at + 4 {
        bail!("truncated tkhd");
    }
    Ok(be32(b, at))
}

fn is_audio(trak: &Atom) -> bool {
    trak.path(&[b"mdia", b"hdlr"]).is_some_and(|h| h.bytes().get(8..12) == Some(b"soun"))
}

pub(crate) fn trak_timescale(trak: &Atom) -> Result<u32> {
    let mdhd = trak.req(&[b"mdia", b"mdhd"])?;
    let b = mdhd.bytes();
    let at = if mdhd.version() == 1 { 20 } else { 12 };
    if b.len() < at + 4 {
        bail!("truncated mdhd");
    }
    Ok(be32(b, at))
}

fn collect_tracks(moov: &Atom, fragments: &[Fragment], mdats: &[Mdat]) -> Result<Vec<Track>> {
    let mut by_id: HashMap<u32, Track> = HashMap::new();
    let mut order = Vec::new();
    for trak in moov.all(b"trak") {
        let id = tkhd_track_id(trak).map_err(|_| err("trak has no tkhd"))?;
        let stsd = trak
            .path(&[b"mdia", b"minf", b"stbl", b"stsd"])
            .filter(|_| trak.path(&[b"mdia", b"mdhd"]).is_some())
            .ok_or_else(|| err(format!("track {id} has incomplete media/sample table")))?;
        if stsd.children().is_empty() {
            bail!("track {id} has empty stsd");
        }
        // Encrypted tracks cannot be converted by merely changing moof/trun into stbl tables.
        if stsd.children().iter().any(|e| &e.kind == b"encv" || &e.kind == b"enca") {
            bail!("track {id} is still encrypted; decrypt it before converting to a progressive MP4");
        }
        if trak_timescale(trak)? == 0 {
            bail!("track {id} has zero media timescale");
        }
        by_id.insert(
            id,
            Track { id, samples: Vec::with_capacity(4096), chunks: Vec::new(), groups: Vec::new(), duration: 0 },
        );
        order.push(id);
    }
    let mut trexs: HashMap<u32, Trex> = HashMap::new();
    for trex in moov.req(&[b"mvex"])?.all(b"trex") {
        let trex = Trex::parse(trex)?;
        if !by_id.contains_key(&trex.track_id) {
            bail!("trex references unknown track {}", trex.track_id);
        }
        trexs.insert(trex.track_id, trex);
    }
    for id in &order {
        if !trexs.contains_key(id) {
            bail!("track {id} has no trex");
        }
    }
    for (i, frag) in fragments.iter().enumerate() {
        collect_fragment(frag, &mdats[frag.mdat], frag.mdat, &trexs, &mut by_id)
            .context(&format!("segment 0 fragment {i}"))?;
    }
    order
        .into_iter()
        .map(|id| {
            let t = by_id.remove(&id).unwrap();
            if t.samples.is_empty() {
                bail!("track {id} contains no samples");
            }
            Ok(t)
        })
        .collect()
}

fn collect_fragment(
    frag: &Fragment,
    mdat: &Mdat,
    mdat_index: usize,
    trexs: &HashMap<u32, Trex>,
    tracks: &mut HashMap<u32, Track>,
) -> Result<()> {
    for traf in frag.moof.all(b"traf") {
        let tfhd = Tfhd::of_traf(traf)?;
        let id = tfhd.track_id;
        let td = tracks.get_mut(&id).ok_or_else(|| err(format!("traf references unknown track {id}")))?;
        let trex = trexs.get(&id);
        let description = tfhd.description.or(trex.map(|t| t.description)).unwrap_or(0);
        if description == 0 {
            bail!("track {id} has sample description index 0");
        }
        let fragment_start = td.samples.len();
        let mut next_offset: Option<u64> = None;
        for (trun_index, trun) in traf.all(b"trun").enumerate() {
            let mut trun = Trun::parse(trun)?;
            trun.fill_defaults(&tfhd, trex);
            if trun.samples.is_empty() {
                continue;
            }
            let offset = if !trun.has(TRUN_DATA_OFFSET) {
                match next_offset {
                    Some(n) => n,
                    None => trun_offset(frag.start, &tfhd, &trun).context(&format!("track {id} trun {trun_index}"))?,
                }
            } else {
                trun_offset(frag.start, &tfhd, &trun).context(&format!("track {id} trun {trun_index}"))?
            };
            let mut size = 0u64;
            for (i, s) in trun.samples.iter().enumerate() {
                if s.size == 0 {
                    bail!("track {id} trun {trun_index} sample {} has zero size", i + 1);
                }
                size += s.size as u64;
            }
            validate_mdat_range(mdat, offset, size).context(&format!("track {id} trun {trun_index}"))?;
            next_offset = Some(offset + size);
            // Each source trun becomes one chunk.
            td.chunks.push(Chunk {
                mdat: mdat_index,
                offset,
                size,
                samples: trun.samples.len() as u32,
                first: td.samples.len(),
                description,
            });
            for s in &trun.samples {
                td.samples.push(*s);
                td.duration += s.duration as u64;
            }
        }
        for sbgp in traf.all(b"sbgp") {
            let parsed = Sbgp::parse(sbgp)?;
            let has_sgpd = traf.all(b"sgpd").any(|g| sgpd_grouping_type(g) == Some(parsed.grouping_type));
            collect_sample_groups(td, &parsed, has_sgpd, fragment_start).context(&format!("track {id}"))?;
        }
    }
    Ok(())
}

pub(crate) fn collect_sample_groups(td: &mut Track, sbgp: &Sbgp, has_sgpd: bool, fragment_start: usize) -> Result<()> {
    let kind = bmff::fourcc(&sbgp.grouping_type);
    // Apple HLS audio fragments may carry fragment-local roll sample group descriptions
    // (random-access hints) or leftover encryption/key-rotation groups (seig/seam);
    // all are omitted from the progressive output without changing sample data.
    if matches!(&sbgp.grouping_type, b"roll" | b"prol" | b"seig" | b"seam") {
        return Ok(());
    }
    if sbgp.version > 1 {
        bail!("sbgp grouping type {kind:?} has unsupported version {}", sbgp.version);
    }
    let mut covered = 0u64;
    for (i, (&count, &index)) in sbgp.counts.iter().zip(&sbgp.indices).enumerate() {
        if count == 0 {
            bail!("sbgp grouping type {kind:?} entry {} has zero sample count", i + 1);
        }
        if covered > u32::MAX as u64 - count as u64 {
            bail!("sbgp grouping type {kind:?} sample count overflows uint32");
        }
        covered += count as u64;
        if index >= 65536 {
            if has_sgpd {
                bail!("sbgp grouping type {kind:?} uses fragment-local sgpd entry {}, which is not supported", index - 65536);
            }
            bail!("sbgp grouping type {kind:?} has invalid group description index {index}");
        }
        td.groups.push(GroupRun {
            grouping_type: sbgp.grouping_type,
            version: sbgp.version,
            flags: sbgp.flags,
            parameter: sbgp.parameter,
            count,
            index,
        });
    }
    let fragment_samples = td.samples.len() - fragment_start;
    if covered != fragment_samples as u64 {
        bail!("sbgp grouping type {kind:?} covers {covered} samples, but the fragment has {fragment_samples}");
    }
    Ok(())
}

/// Absolute source offset of a trun: tfhd base-data-offset or the moof start, plus the trun
/// data offset.
pub(crate) fn trun_offset(moof_start: u64, tfhd: &Tfhd, trun: &Trun) -> Result<u64> {
    let mut base = moof_start as i64;
    if let Some(b) = tfhd.base_data_offset {
        if b > i64::MAX as u64 {
            bail!("base-data-offset exceeds int64 range");
        }
        base = b as i64;
    }
    if trun.has(TRUN_DATA_OFFSET) {
        base += trun.data_offset as i64;
    }
    if base < 0 {
        bail!("calculated negative media data offset {base}");
    }
    Ok(base as u64)
}

pub(crate) fn validate_mdat_range(mdat: &Mdat, offset: u64, size: u64) -> Result<()> {
    let start = mdat.payload_start();
    let payload = mdat.size - mdat.header;
    if offset < start {
        bail!("sample offset {offset} before mdat payload {start}");
    }
    let relative = offset - start;
    if relative > payload {
        bail!("sample offset {offset} is beyond mdat payload size {payload}");
    }
    if size > payload - relative {
        bail!("sample range [{offset},{}) exceeds mdat payload [{start},{})", offset + size, start + payload);
    }
    Ok(())
}

pub(crate) fn validate_source_ranges(tracks: &[Track]) -> Result<()> {
    let mut ranges: Vec<(usize, u64, u64, u32, usize)> = Vec::new();
    for t in tracks {
        for (i, c) in t.chunks.iter().enumerate() {
            ranges.push((c.mdat, c.offset, c.offset + c.size, t.id, i));
        }
    }
    ranges.sort_by_key(|r| (r.0, r.1, r.2));
    for w in ranges.windows(2) {
        let (p, c) = (w[0], w[1]);
        if p.0 == c.0 && c.1 < p.2 {
            bail!(
                "overlapping source ranges: track {} chunk {} [{},{}) and track {} chunk {} [{},{})",
                p.3,
                p.4,
                p.1,
                p.2,
                c.3,
                c.4,
                c.1,
                c.2
            );
        }
    }
    Ok(())
}

fn set_versioned(atom: &mut Atom, v0_at: usize, v1_at: usize, value: u64) {
    let v1 = atom.version() == 1;
    let b = atom.bytes_mut();
    if v1 {
        put64(b, v1_at, value);
    } else {
        put32(b, v0_at, value as u32);
    }
}

pub(crate) fn build_progressive_moov(moov: &mut Atom, tracks: &[Track]) -> Result<()> {
    let mvhd = moov.req(&[b"mvhd"])?;
    let movie_timescale = be32(mvhd.bytes(), if mvhd.version() == 1 { 20 } else { 12 }) as u64;
    if movie_timescale == 0 {
        bail!("mvhd has zero timescale");
    }
    let by_id: HashMap<u32, &Track> = tracks.iter().map(|t| (t.id, t)).collect();
    let mut max_duration = 0u64;
    for trak in moov.children_mut().iter_mut().filter(|c| &c.kind == b"trak") {
        let id = tkhd_track_id(trak)?;
        let td = *by_id.get(&id).ok_or_else(|| err(format!("track {id} is missing collected data")))?;
        if is_audio(trak) {
            strip_entry_padding(trak.req_mut(&[b"mdia", b"minf", b"stbl", b"stsd"])?);
        }
        let remap = merge_duplicate_entries(trak.req_mut(&[b"mdia", b"minf", b"stbl", b"stsd"])?);
        let descriptions = normalize_descriptions(td, &remap)?;
        rebuild_sample_table(trak.req_mut(&[b"mdia", b"minf", b"stbl"])?, td, &descriptions)?;
        // mdhd duration is in the media timescale.
        set_versioned(trak.req_mut(&[b"mdia", b"mdhd"])?, 16, 24, td.duration);
        let duration = track_duration(trak, movie_timescale, td.duration).context(&format!("track {id}"))?;
        // Version 0 keeps the low 32 bits, like mp4ff; the movie duration uses the full value.
        set_versioned(trak.req_mut(&[b"tkhd"])?, 20, 28, duration);
        max_duration = max_duration.max(duration);
    }
    set_versioned(moov.req_mut(&[b"mvhd"])?, 16, 24, max_duration);
    Ok(())
}

/// Movie-timescale duration of a progressive track. Fragmented initialization segments
/// commonly carry a single placeholder edit with segment_duration 0 while media_time is
/// already known; it is completed from the media duration.
fn track_duration(trak: &mut Atom, movie_timescale: u64, media_duration: u64) -> Result<u64> {
    let media_timescale = trak_timescale(trak)? as u64;
    let Some(edts) = trak.child_mut(b"edts") else {
        return scale_duration(media_duration, media_timescale, movie_timescale);
    };
    // (elst index, entry position, version 1, media_time, rate) of zero-duration entries.
    let mut total = 0u64;
    let mut zeros = Vec::new();
    for (ei, elst) in edts.children().iter().enumerate().filter(|(_, c)| &c.kind == b"elst") {
        let b = elst.bytes();
        let v1 = elst.version() == 1;
        let (entry, dur) = if v1 { (20, 8) } else { (12, 4) };
        let n = if b.len() >= 8 { be32(b, 4) as usize } else { 0 };
        for i in 0..n {
            let at = 8 + i * entry;
            if b.len() < at + entry {
                bail!("truncated elst");
            }
            let d = if v1 { bmff::be64(b, at) } else { be32(b, at) as u64 };
            if d == 0 {
                let media_time = if v1 { bmff::be64(b, at + dur) as i64 } else { be32(b, at + dur) as i32 as i64 };
                let rate_int = bmff::be16(b, at + 2 * dur) as i16;
                let rate_frac = bmff::be16(b, at + 2 * dur + 2) as i16;
                zeros.push((ei, at, v1, media_time, rate_int, rate_frac));
                continue;
            }
            total = total.checked_add(d).ok_or_else(|| err("edit list duration overflows uint64"))?;
        }
    }
    if total != 0 {
        return Ok(total);
    }
    if zeros.len() != 1 {
        bail!("edit list has {} zero-duration entries; cannot determine presentation duration", zeros.len());
    }
    let (ei, at, v1, media_time, rate_int, rate_frac) = zeros[0];
    if media_time < 0 || rate_int != 1 || rate_frac != 0 {
        bail!("zero-duration edit list placeholder is not a forward media edit");
    }
    let media_time = media_time as u64;
    if media_time > media_duration {
        bail!("edit list media time {media_time} exceeds media duration {media_duration}");
    }
    let segment = scale_duration(media_duration - media_time, media_timescale, movie_timescale)
        .context("scale edit list duration")?;
    if segment == 0 {
        bail!("edit list presentation duration rounds to zero");
    }
    let b = edts.children_mut()[ei].bytes_mut();
    if v1 {
        put64(b, at, segment);
    } else {
        put32(b, at, segment as u32);
    }
    Ok(segment)
}

/// Rescales a duration without overflowing the intermediate multiplication.
fn scale_duration(value: u64, from: u64, to: u64) -> Result<u64> {
    if from == 0 {
        bail!("source timescale is zero");
    }
    if to == 0 {
        bail!("destination timescale is zero");
    }
    if value == 0 || from == to {
        return Ok(value);
    }
    let (q, r) = (value / from, value % from);
    let mut result = q.checked_mul(to).ok_or_else(|| err("duration scaling overflows uint64"))?;
    if r != 0 {
        result = result.checked_add(r * to / from).ok_or_else(|| err("duration scaling overflows uint64"))?;
    }
    Ok(result)
}

/// Removes `free`/`skip` boxes from audio sample entries. Decryption keeps the former `sinf`
/// of an entry as a `free` box of the same size. Most players ignore it, but the Windows ALAC
/// parser rejects an `alac` entry with anything after its config box: the whole file then
/// shows neither tags nor duration in Explorer.
fn strip_entry_padding(stsd: &mut Atom) {
    const PADDING: [&FourCC; 2] = [b"free", b"skip"];
    for entry in stsd.children_mut() {
        let Body::Data(payload) = &mut entry.body else { continue };
        let head = audio_sample_entry_head(payload);
        if payload.len() < head {
            continue;
        }
        let Ok(boxes) = bmff::spans(payload, head, payload.len()) else { continue };
        if !boxes.iter().any(|b| PADDING.contains(&&b.kind)) {
            continue;
        }
        let mut kept = payload[..head].to_vec();
        for b in boxes.iter().filter(|b| !PADDING.contains(&&b.kind)) {
            kept.extend_from_slice(&payload[b.start..b.end]);
        }
        *payload = kept;
    }
}

/// Drops stsd entries that are byte-identical to an earlier one and returns the new 1-based
/// index of every original entry. Apple Music songs carry one entry per key (prefetch for
/// the first chunk, then the real key); once decrypted they are identical, but switching
/// index mid-stream makes VLC recreate the decoder and flush the audio already queued
/// (about 2 s before the switch).
fn merge_duplicate_entries(stsd: &mut Atom) -> Vec<u32> {
    let mut kept: Vec<Atom> = Vec::new();
    let mut remap = Vec::new();
    for entry in stsd.children_mut().drain(..) {
        match kept.iter().position(|k| *k == entry) {
            Some(i) => remap.push(i as u32 + 1),
            None => {
                kept.push(entry);
                remap.push(kept.len() as u32);
            }
        }
    }
    let count = kept.len() as u32;
    *stsd.children_mut() = kept;
    if let Body::Tree { head, .. } = &mut stsd.body {
        if head.len() >= 8 {
            put32(head, 4, count);
        }
    }
    remap
}

/// Sample description index of every chunk, after `remap` from [`merge_duplicate_entries`].
/// Some sources carry a stale index although stsd has a single entry; strict demuxers such
/// as VLC then recreate the decoder and may stop, so the only existing entry is used.
fn normalize_descriptions(td: &Track, remap: &[u32]) -> Result<Vec<u32>> {
    let entries = remap.len() as u32;
    if entries == 0 {
        bail!("track {} has empty stsd", td.id);
    }
    td.chunks
        .iter()
        .enumerate()
        .map(|(i, c)| match c.description {
            0 => bail!("track {} chunk {i} has sample description index 0", td.id),
            d if d <= entries => Ok(remap[d as usize - 1]),
            _ if entries == 1 => Ok(1),
            d => bail!("track {} chunk {i} references sample description {d}, but stsd has {entries} entries", td.id),
        })
        .collect()
}

fn full(kind: &FourCC, version: u8, body: Vec<u8>) -> Atom {
    let mut b = version_flags(version, 0).to_vec();
    b.extend(body);
    Atom::data(kind, b)
}

fn rebuild_sample_table(stbl: &mut Atom, td: &Track, descriptions: &[u32]) -> Result<()> {
    // stsd keeps the codec configuration; non-encryption sample group descriptions are
    // kept and their fragment assignments rebuilt. Other metadata would need a semantic
    // conversion and is refused.
    let mut stsd = None;
    let mut sgpds = Vec::new();
    for child in stbl.children_mut().drain(..) {
        match &child.kind {
            b"stsd" => stsd = Some(child),
            b"stts" | b"ctts" | b"stsc" | b"stsz" | b"stss" | b"stco" | b"co64" => {}
            b"sgpd" => {
                if !matches!(sgpd_grouping_type(&child).as_ref(), Some(b"seig") | Some(b"seam")) {
                    sgpds.push(child);
                }
            }
            k => bail!(
                "track {} has unsupported stbl child {:?}; refusing to silently change its semantics",
                td.id,
                bmff::fourcc(k)
            ),
        }
    }
    let stsd = stsd.ok_or_else(|| err(format!("track {} has no stsd", td.id)))?;
    let mut children = vec![stsd];

    // stts
    let mut runs: Vec<(u32, u32)> = Vec::new();
    for s in &td.samples {
        match runs.last_mut() {
            Some((n, d)) if *d == s.duration => *n += 1,
            _ => runs.push((1, s.duration)),
        }
    }
    let mut b = (runs.len() as u32).to_be_bytes().to_vec();
    runs.iter().for_each(|(n, d)| {
        b.extend_from_slice(&n.to_be_bytes());
        b.extend_from_slice(&d.to_be_bytes());
    });
    children.push(full(b"stts", 0, b));

    // ctts (version 1, signed offsets) only when some offset is non-zero.
    if td.samples.iter().any(|s| s.cto != 0) {
        let mut runs: Vec<(u32, i32)> = Vec::new();
        for s in &td.samples {
            match runs.last_mut() {
                Some((n, o)) if *o == s.cto => *n += 1,
                _ => runs.push((1, s.cto)),
            }
        }
        let mut b = (runs.len() as u32).to_be_bytes().to_vec();
        runs.iter().for_each(|(n, o)| {
            b.extend_from_slice(&n.to_be_bytes());
            b.extend_from_slice(&o.to_be_bytes());
        });
        children.push(full(b"ctts", 1, b));
    }

    // stsc: consecutive chunks with the same mapping share an entry.
    let mut entries: Vec<[u32; 3]> = Vec::new();
    for (i, c) in td.chunks.iter().enumerate() {
        let d = descriptions[i];
        match entries.last() {
            Some(&[_, n, desc]) if n == c.samples && desc == d => {}
            _ => entries.push([i as u32 + 1, c.samples, d]),
        }
    }
    let mut b = (entries.len() as u32).to_be_bytes().to_vec();
    entries.iter().flatten().for_each(|v| b.extend_from_slice(&v.to_be_bytes()));
    children.push(full(b"stsc", 0, b));

    // stsz
    let uniform = td.samples[0].size;
    let mut b = Vec::new();
    if td.samples.iter().all(|s| s.size == uniform) {
        b.extend_from_slice(&uniform.to_be_bytes());
        b.extend_from_slice(&(td.samples.len() as u32).to_be_bytes());
    } else {
        b.extend_from_slice(&0u32.to_be_bytes());
        b.extend_from_slice(&(td.samples.len() as u32).to_be_bytes());
        td.samples.iter().for_each(|s| b.extend_from_slice(&s.size.to_be_bytes()));
    }
    children.push(full(b"stsz", 0, b));

    // stss, omitted when every sample is sync. The normative marker is
    // sample_is_non_sync_sample (flags bit 16).
    let sync: Vec<u32> = td
        .samples
        .iter()
        .enumerate()
        .filter(|(_, s)| s.flags & 0x0001_0000 == 0)
        .map(|(i, _)| i as u32 + 1)
        .collect();
    if sync.len() != td.samples.len() {
        let mut b = (sync.len() as u32).to_be_bytes().to_vec();
        sync.iter().for_each(|v| b.extend_from_slice(&v.to_be_bytes()));
        children.push(full(b"stss", 0, b));
    }

    // stco placeholder; install_chunk_offsets fills it or switches to co64.
    children.push(full(b"stco", 0, 0u32.to_be_bytes().to_vec()));

    let sbgps = build_sbgps(&sgpds, td)?;
    children.extend(sgpds);
    children.extend(sbgps);
    *stbl.children_mut() = children;
    Ok(())
}

fn sgpd_entry_count(sgpd: &Atom) -> u32 {
    let b = sgpd.bytes();
    let at = match b.first() {
        Some(v) if *v >= 1 => 12,
        _ => 8,
    };
    if b.len() >= at + 4 {
        be32(b, at)
    } else {
        0
    }
}

fn build_sbgps(sgpds: &[Atom], td: &Track) -> Result<Vec<Atom>> {
    let mut counts: HashMap<FourCC, u32> = HashMap::new();
    for sgpd in sgpds {
        let kind = sgpd_grouping_type(sgpd).unwrap_or(*b"    ");
        if counts.insert(kind, sgpd_entry_count(sgpd)).is_some() {
            bail!("track {} has multiple sgpd boxes for grouping type {:?}", td.id, bmff::fourcc(&kind));
        }
    }
    let mut sbgps: Vec<Sbgp> = Vec::new();
    for run in &td.groups {
        let kind = bmff::fourcc(&run.grouping_type);
        if run.count == 0 {
            bail!("track {} sample group {kind:?} has zero sample count", td.id);
        }
        if run.index != 0 {
            let n = *counts
                .get(&run.grouping_type)
                .ok_or_else(|| err(format!("track {} sample group {kind:?} has no sgpd description box", td.id)))?;
            if run.index > n {
                bail!("track {} sample group {kind:?} references description {}, but sgpd has {n} entries", td.id, run.index);
            }
        }
        let at = match sbgps.iter().position(|s| s.grouping_type == run.grouping_type) {
            Some(at) => {
                let s = &sbgps[at];
                if s.version != run.version || s.flags != run.flags || s.parameter != run.parameter {
                    bail!("track {} sample group {kind:?} has inconsistent sbgp versions or flags", td.id);
                }
                at
            }
            None => {
                sbgps.push(Sbgp {
                    version: run.version,
                    flags: run.flags,
                    grouping_type: run.grouping_type,
                    parameter: run.parameter,
                    ..Sbgp::default()
                });
                sbgps.len() - 1
            }
        };
        let s = &mut sbgps[at];
        if s.indices.last() == Some(&run.index) {
            let last = s.counts.last_mut().unwrap();
            *last = last
                .checked_add(run.count)
                .ok_or_else(|| err(format!("track {} sample group {kind:?} sample count overflows uint32", td.id)))?;
            continue;
        }
        s.counts.push(run.count);
        s.indices.push(run.index);
    }
    Ok(sbgps.iter().map(Sbgp::encode).collect())
}

/// Makes sure `moov.udta.meta` has an `hdlr` and an `ilst`, so tag writers find a ready
/// structure and adding metadata later does not restructure the file. A non-empty `tags`
/// becomes the `ilst` payload.
pub(crate) fn ensure_tag_metadata(moov: &mut Atom, tags: &[u8]) -> Result<()> {
    if !tags.is_empty() {
        // Each item must be a whole box: a malformed list would corrupt moov.
        bmff::spans(tags, 0, tags.len()).context("invalid ilst items")?;
    }
    let hdlr = || {
        let mut b = version_flags(0, 0).to_vec();
        b.extend_from_slice(&0u32.to_be_bytes());
        b.extend_from_slice(b"mdir");
        b.extend_from_slice(&[0; 12]);
        b.extend_from_slice(b"mp4ff mdir handler\0");
        Atom::data(b"hdlr", b)
    };
    if !moov.children().iter().any(|c| &c.kind == b"udta" && c.is_tree()) {
        moov.children_mut().push(Atom::tree(b"udta", Vec::new(), Vec::new()));
    }
    let udta = moov.children_mut().iter_mut().find(|c| &c.kind == b"udta" && c.is_tree()).unwrap();
    let Some(meta) = udta.children_mut().iter_mut().find(|c| &c.kind == b"meta" && c.is_tree()) else {
        udta.children_mut().push(Atom::tree(
            b"meta",
            version_flags(0, 0).to_vec(),
            vec![hdlr(), Atom::data(b"ilst", tags.to_vec())],
        ));
        return Ok(());
    };
    if meta.bytes().is_empty() {
        // QuickTime meta: give it the 4-byte version/flags of an ISO meta.
        *meta.bytes_mut() = version_flags(0, 0).to_vec();
    }
    if meta.child(b"hdlr").is_none() {
        meta.children_mut().push(hdlr());
    }
    match meta.children_mut().iter_mut().find(|c| &c.kind == b"ilst") {
        Some(ilst) if !tags.is_empty() => *ilst = Atom::data(b"ilst", tags.to_vec()),
        Some(_) => {}
        None => meta.children_mut().push(Atom::data(b"ilst", tags.to_vec())),
    }
    Ok(())
}

#[derive(Clone, Copy)]
pub(crate) struct ChunkRef {
    pub(crate) track: usize,
    pub(crate) chunk: usize,
}

/// Output chunk order: track after track, each track's chunks in order.
pub(crate) fn write_order(tracks: &[Track]) -> Vec<ChunkRef> {
    tracks
        .iter()
        .enumerate()
        .flat_map(|(t, tr)| (0..tr.chunks.len()).map(move |c| ChunkRef { track: t, chunk: c }))
        .collect()
}

/// Groups chunks, in write order, into consecutive mdat boxes and returns each box's payload
/// size. A chunk never spans two boxes.
pub(crate) fn plan_mdats(tracks: &[Track], order: &[ChunkRef]) -> Result<Vec<u64>> {
    let mut sizes = Vec::new();
    let mut current = 0u64;
    for r in order {
        let size = tracks[r.track].chunks[r.chunk].size;
        if size > MAX_MDAT_PAYLOAD {
            bail!("track {} chunk {} size {size} exceeds the mdat size limit", tracks[r.track].id, r.chunk);
        }
        if current > 0 && current + size > MAX_MDAT_PAYLOAD {
            sizes.push(current);
            current = 0;
        }
        current += size;
    }
    if current == 0 {
        bail!("output contains no media data");
    }
    sizes.push(current);
    Ok(sizes)
}

fn stbl_of(moov: &mut Atom, id: u32) -> Result<&mut Atom> {
    for trak in moov.children_mut().iter_mut().filter(|c| &c.kind == b"trak") {
        if tkhd_track_id(trak)? == id {
            return trak.req_mut(&[b"mdia", b"minf", b"stbl"]);
        }
    }
    bail!("track {id}: stbl not found")
}

fn set_offsets(stbl: &mut Atom, offsets: &[u64], wide: bool) -> Result<()> {
    let at = stbl
        .children()
        .iter()
        .position(|c| &c.kind == b"stco" || &c.kind == b"co64")
        .ok_or_else(|| err("track has no stco"))?;
    let mut b = (offsets.len() as u32).to_be_bytes().to_vec();
    for &o in offsets {
        if wide {
            b.extend_from_slice(&o.to_be_bytes());
        } else {
            b.extend_from_slice(&(o as u32).to_be_bytes());
        }
    }
    stbl.children_mut()[at] = full(if wide { b"co64" } else { b"stco" }, 0, b);
    Ok(())
}

/// Absolute output offset of every chunk per track, and the largest one, for the layout
/// ftyp, moov, mdat[, mdat...].
fn chunk_offsets(ftyp_size: u64, moov_size: u64, tracks: &[Track], order: &[ChunkRef]) -> (Vec<Vec<u64>>, u64) {
    let mut payload = ftyp_size + moov_size + MDAT_HEADER;
    let mut current = 0u64;
    let mut max = 0u64;
    let mut offsets: Vec<Vec<u64>> = tracks.iter().map(|t| vec![0; t.chunks.len()]).collect();
    for r in order {
        let size = tracks[r.track].chunks[r.chunk].size;
        if current > 0 && current + size > MAX_MDAT_PAYLOAD {
            payload += MDAT_HEADER;
            current = 0;
        }
        current += size;
        offsets[r.track][r.chunk] = payload;
        max = max.max(payload);
        payload += size;
    }
    (offsets, max)
}

pub(crate) fn install_chunk_offsets(ftyp_size: u64, moov: &mut Atom, tracks: &[Track], order: &[ChunkRef]) -> Result<()> {
    // stco size depends on its entry count: size the tables before measuring moov.
    for t in tracks {
        if t.chunks.is_empty() {
            bail!("track {} has no output chunks", t.id);
        }
        set_offsets(stbl_of(moov, t.id)?, &vec![0; t.chunks.len()], false)?;
    }
    let (offsets, max) = chunk_offsets(ftyp_size, moov.size(), tracks, order);
    let wide = max > STCO_OFFSET_LIMIT;
    let offsets = if wide {
        // co64 entries are twice as large, so moov grows and every offset moves.
        for t in tracks {
            set_offsets(stbl_of(moov, t.id)?, &vec![0; t.chunks.len()], true)?;
        }
        chunk_offsets(ftyp_size, moov.size(), tracks, order).0
    } else {
        offsets
    };
    for (t, o) in tracks.iter().zip(&offsets) {
        set_offsets(stbl_of(moov, t.id)?, o, wide)?;
    }
    Ok(())
}

/// Appends the planned `mdat` boxes to `out`, copying every chunk from `input`, and returns
/// how many ALAC packets received an end tag.
fn write_mdats(
    out: &mut Vec<u8>,
    input: &[u8],
    tracks: &[Track],
    mdats: &[Mdat],
    order: &[ChunkRef],
    mdat_sizes: &[u64],
) -> Result<()> {
    let mut next = 0;
    let mut remaining = 0u64;
    for rf in order {
        let t = &tracks[rf.track];
        let c = &t.chunks[rf.chunk];
        if remaining == 0 {
            let &size = mdat_sizes.get(next).ok_or_else(|| err("media data exceeds planned mdat boxes"))?;
            next += 1;
            remaining = size;
            let total = size + MDAT_HEADER;
            if total >= 1 << 32 {
                bail!("normal mdat size {total} exceeds 32-bit size field");
            }
            out.extend_from_slice(&(total as u32).to_be_bytes());
            out.extend_from_slice(b"mdat");
        }
        if c.size > remaining {
            bail!("track {} chunk {} does not fit its planned mdat box", t.id, rf.chunk);
        }
        remaining -= c.size;
        let m = &mdats[c.mdat];
        if c.offset < m.payload_start() || c.offset + c.size > m.start + m.size {
            bail!("copy track {} chunk {}: range outside mdat", t.id, rf.chunk);
        }
        out.extend_from_slice(&input[c.offset as usize..(c.offset + c.size) as usize]);
    }
    if remaining != 0 || next != mdat_sizes.len() {
        bail!("written media data does not match the planned mdat boxes");
    }
    Ok(())
}
