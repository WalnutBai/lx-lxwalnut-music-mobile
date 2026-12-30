//! Progressive (non-fragmented) Apple Music m4p handling.
//!
//! The Linglan AM endpoint can return a "wrapper-lite" MP4: a complete `moov`
//! sample table plus a plaintext mdat whose sample entry is still tagged
//! `drms` with a `sinf` box. Such a file is not playable as-is (the entry type
//! says DRM), but the samples themselves are clear — renaming `drms` to its
//! `frma` codec (`mp4a` / `alac` / ...) and freeing `sinf` is enough.
//!
//! When the entry really is ALAC, the samples are decoded here (software
//! decoding) and re-encoded as FLAC, which every Android player can play.

use std::fs;

use crate::bmff::{self, audio_sample_entry_head, be32, be64, FourCC, Span};
use crate::errors::RinhaError;

type Result<T> = std::result::Result<T, RinhaError>;

fn err(msg: impl Into<String>) -> RinhaError {
    RinhaError::Fmp4Error(msg.into())
}

fn find_child(data: &[u8], parent: &Span, kind: &FourCC) -> Option<Span> {
    bmff::spans(data, parent.start + parent.header, parent.end)
        .ok()?
        .into_iter()
        .find(|s| &s.kind == kind)
}

fn find_path(data: &[u8], mut span: Span, path: &[&FourCC]) -> Option<Span> {
    for want in path {
        span = find_child(data, &span, want)?;
    }
    Some(span)
}

fn top_level(data: &[u8], kind: &FourCC) -> Option<Span> {
    bmff::spans(data, 0, data.len())
        .ok()?
        .into_iter()
        .find(|s| &s.kind == kind)
}

#[derive(Clone, Debug)]
pub struct SampleEntryInfo {
    pub typ: FourCC,
    pub format: Option<FourCC>,
    pub scheme: Option<FourCC>,
    pub entry_start: usize,
    pub entry_end: usize,
    pub sinf: Option<Span>,
    /// ALAC magic cookie (box payload after version/flags), when present.
    pub alac_cookie: Option<Vec<u8>>,
}

fn parse_sample_entry(data: &[u8]) -> Result<Option<SampleEntryInfo>> {
    let Some(moov) = top_level(data, b"moov") else {
        return Ok(None);
    };
    let Some(trak) = bmff::spans(data, moov.start + moov.header, moov.end)?
        .into_iter()
        .find(|s| &s.kind == b"trak")
    else {
        return Ok(None);
    };
    let Some(stbl) = find_path(data, trak, &[b"mdia", b"minf", b"stbl"]) else {
        return Ok(None);
    };
    let Some(stsd) = find_child(data, &stbl, b"stsd") else {
        return Ok(None);
    };
    let payload = stsd.payload();
    if payload.len() < 8 {
        return Err(err("truncated stsd"));
    }
    let Some(entry) = bmff::spans(data, payload.start + 8, payload.end)?.into_iter().next() else {
        return Ok(None);
    };
    let head = if &entry.kind == b"encv" {
        78
    } else {
        audio_sample_entry_head(&data[entry.payload()])
    };
    let child_start = entry.start + entry.header + head;
    let children = if child_start < entry.end {
        bmff::spans(data, child_start, entry.end).unwrap_or_default()
    } else {
        Vec::new()
    };
    let mut sinf = None;
    let mut frma = None;
    let mut scheme = None;
    let mut alac_cookie = None;
    for c in &children {
        match &c.kind {
            b"sinf" => {
                sinf = Some(*c);
                if let Ok(inner) = bmff::spans(data, c.start + c.header, c.end) {
                    for ic in inner {
                        let p = &data[ic.payload()];
                        if &ic.kind == b"frma" && p.len() >= 4 {
                            frma = Some(p[..4].try_into().unwrap());
                        }
                        if &ic.kind == b"schm" && p.len() >= 8 {
                            scheme = Some(p[4..8].try_into().unwrap());
                        }
                    }
                }
            }
            b"alac" => {
                let p = &data[c.payload()];
                if p.len() >= 28 {
                    alac_cookie = Some(p[4..28].to_vec());
                }
            }
            b"wave" => {
                if let Ok(inner) = bmff::spans(data, c.start + c.header, c.end) {
                    for ic in inner {
                        if &ic.kind == b"alac" {
                            let p = &data[ic.payload()];
                            if p.len() >= 28 {
                                alac_cookie = Some(p[4..28].to_vec());
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
    Ok(Some(SampleEntryInfo {
        typ: entry.kind,
        format: frma,
        scheme,
        entry_start: entry.start,
        entry_end: entry.end,
        sinf,
        alac_cookie,
    }))
}

/// Codec advertised by the (possibly still `drms`/`enca`) sample entry.
pub fn probe_codec(data: &[u8]) -> Result<String> {
    let Some(entry) = parse_sample_entry(data)? else {
        return Ok(String::new());
    };
    let codec = entry.format.unwrap_or(entry.typ);
    Ok(bmff::fourcc(&codec))
}

/// Rename `drms`/`enca` to its real codec and free the `sinf` box in place.
/// Length preserving: the sample table and chunk offsets stay valid.
pub fn sanitize_progressive(data: &mut [u8]) -> Result<String> {
    let Some(entry) = parse_sample_entry(data)? else {
        return Err(err("not a progressive MP4 (no audio sample entry)"));
    };
    // `itun` is legacy FairPlay 1 (iTunes m4p). Its samples use a different
    // cipher than FairPlay Streaming, so a template decrypt is not applicable.
    if matches!(&entry.scheme, Some(s) if s == b"itun") {
        return Err(err("fairplay1_m4p: legacy FairPlay 1 asset is not supported"));
    }
    let codec = entry.format.unwrap_or(entry.typ);
    if matches!(&entry.typ, b"drms" | b"enca") {
        if entry.format.is_none() {
            return Err(err("DRM sample entry has no sinf/frma box"));
        }
        data[entry.entry_start + 4..entry.entry_start + 8].copy_from_slice(&codec);
    }
    if let Some(sinf) = entry.sinf {
        data[sinf.start + 4..sinf.start + 8].copy_from_slice(b"free");
        data[sinf.payload()].fill(0);
    }
    Ok(bmff::fourcc(&codec))
}

// ---------------------------------------------------------------------------
// Sample table
// ---------------------------------------------------------------------------

struct Layout {
    entry: SampleEntryInfo,
    sizes: Vec<u32>,
    stsc: Vec<(u32, u32)>,
    chunks: Vec<u64>,
    mdat_start: usize,
    mdat_end: usize,
    media_time: u64,
    media_duration: u64,
    timescale: u32,
    movie_timescale: u32,
    elapsed_duration: Option<u64>,
    sample_rate: u32,
    channels: u8,
    bit_depth: u8,
}

fn parse_stsz(data: &[u8], b: &Span) -> Result<Vec<u32>> {
    let p = b.payload();
    if p.len() < 12 {
        return Err(err("truncated stsz"));
    }
    let size = be32(data, p.start + 4);
    let count = be32(data, p.start + 8) as usize;
    if size != 0 {
        return Ok(vec![size; count]);
    }
    if p.end < p.start + 12 + count * 4 {
        return Err(err("truncated stsz entries"));
    }
    Ok((0..count).map(|i| be32(data, p.start + 12 + i * 4)).collect())
}

fn parse_stz2(data: &[u8], b: &Span) -> Result<Vec<u32>> {
    let p = b.payload();
    if p.len() < 12 {
        return Err(err("truncated stz2"));
    }
    let field = data[p.start + 7];
    let count = be32(data, p.start + 8) as usize;
    let base = p.start + 12;
    let bytes = match field {
        4 => (count + 1) / 2,
        8 => count,
        16 => count * 2,
        n => return Err(err(format!("unsupported stz2 field size {n}"))),
    };
    if p.end < base + bytes {
        return Err(err("truncated stz2 entries"));
    }
    let mut out = Vec::with_capacity(count);
    match field {
        4 => {
            for i in 0..count {
                let v = data[base + i / 2];
                out.push(u32::from(if i % 2 == 0 { v >> 4 } else { v & 0x0f }));
            }
        }
        8 => out.extend(data[base..base + count].iter().map(|&v| u32::from(v))),
        _ => {
            for i in 0..count {
                out.push(u32::from(u16::from_be_bytes([data[base + i * 2], data[base + i * 2 + 1]])));
            }
        }
    }
    Ok(out)
}

fn parse_stsc(data: &[u8], b: &Span) -> Result<Vec<(u32, u32)>> {
    let p = b.payload();
    if p.len() < 8 {
        return Err(err("truncated stsc"));
    }
    let n = be32(data, p.start + 4) as usize;
    if p.end < p.start + 8 + n * 12 {
        return Err(err("truncated stsc entries"));
    }
    Ok((0..n)
        .map(|i| {
            let at = p.start + 8 + i * 12;
            (be32(data, at), be32(data, at + 4))
        })
        .collect())
}

fn parse_chunks(data: &[u8], stbl: &Span) -> Result<Vec<u64>> {
    if let Some(b) = find_child(data, stbl, b"stco") {
        let p = b.payload();
        if p.len() < 8 {
            return Err(err("truncated stco"));
        }
        let n = be32(data, p.start + 4) as usize;
        if p.end < p.start + 8 + n * 4 {
            return Err(err("truncated stco entries"));
        }
        return Ok((0..n).map(|i| u64::from(be32(data, p.start + 8 + i * 4))).collect());
    }
    if let Some(b) = find_child(data, stbl, b"co64") {
        let p = b.payload();
        if p.len() < 8 {
            return Err(err("truncated co64"));
        }
        let n = be32(data, p.start + 4) as usize;
        if p.end < p.start + 8 + n * 8 {
            return Err(err("truncated co64 entries"));
        }
        return Ok((0..n).map(|i| be64(data, p.start + 8 + i * 8)).collect());
    }
    Err(err("missing stco/co64"))
}

fn mdhd_timescale_duration(data: &[u8], mdhd: &Span) -> (u32, u64) {
    let p = mdhd.payload();
    let v = data[p.start];
    if v == 1 {
        (be32(data, p.start + 20), be64(data, p.start + 24))
    } else {
        (be32(data, p.start + 12), u64::from(be32(data, p.start + 16)))
    }
}

fn mvhd_timescale(data: &[u8], moov: &Span) -> u32 {
    let Some(mvhd) = find_child(data, moov, b"mvhd") else { return 0 };
    let p = mvhd.payload();
    if data[p.start] == 1 {
        be32(data, p.start + 20)
    } else {
        be32(data, p.start + 12)
    }
}

fn elst_media_time(data: &[u8], trak: &Span) -> (u64, Option<u64>) {
    let Some(elst) = find_path(data, *trak, &[b"edts", b"elst"]) else {
        return (0, None);
    };
    let p = elst.payload();
    let v = data[p.start];
    let count = be32(data, p.start + 4) as usize;
    if count == 0 {
        return (0, None);
    }
    let at = p.start + 8;
    if v == 1 {
        let dur = be64(data, at);
        let media = i64::from_be_bytes(data[at + 8..at + 16].try_into().unwrap());
        (media.max(0) as u64, Some(dur))
    } else {
        let dur = u64::from(be32(data, at));
        let media = i32::from_be_bytes(data[at + 4..at + 8].try_into().unwrap());
        (media.max(0) as u64, Some(dur))
    }
}

fn parse_layout(data: &[u8]) -> Result<Layout> {
    let moov = top_level(data, b"moov").ok_or_else(|| err("missing moov"))?;
    let trak = bmff::spans(data, moov.start + moov.header, moov.end)?
        .into_iter()
        .find(|s| &s.kind == b"trak")
        .ok_or_else(|| err("missing trak"))?;
    let stbl = find_path(data, trak, &[b"mdia", b"minf", b"stbl"]).ok_or_else(|| err("missing stbl"))?;
    let entry = parse_sample_entry(data)?.ok_or_else(|| err("missing sample entry"))?;

    let sizes = if let Some(b) = find_child(data, &stbl, b"stsz") {
        parse_stsz(data, &b)?
    } else if let Some(b) = find_child(data, &stbl, b"stz2") {
        parse_stz2(data, &b)?
    } else {
        return Err(err("missing stsz/stz2"));
    };
    let stsc = parse_stsc(data, &find_child(data, &stbl, b"stsc").ok_or_else(|| err("missing stsc"))?)?;
    let chunks = parse_chunks(data, &stbl)?;

    let mdhd = find_path(data, trak, &[b"mdia", b"mdhd"]).ok_or_else(|| err("missing mdhd"))?;
    let (timescale, media_duration) = mdhd_timescale_duration(data, &mdhd);
    let movie_timescale = mvhd_timescale(data, &moov);
    let (media_time, segment_duration) =
        if movie_timescale > 0 { elst_media_time(data, &trak) } else { (0, None) };
    let elapsed_duration = segment_duration.and_then(|d| {
        if movie_timescale > 0 {
            Some(d.saturating_mul(u64::from(timescale)) / u64::from(movie_timescale))
        } else {
            None
        }
    });

    let mdat = top_level(data, b"mdat").ok_or_else(|| err("missing mdat"))?;

    let cookie = entry.alac_cookie.clone().ok_or_else(|| err("missing alac magic cookie"))?;
    let info = alac::StreamInfo::from_cookie(&cookie)
        .or_else(|_| alac::StreamInfo::from_cookie(&cookie[4.min(cookie.len())..]))
        .map_err(|e| err(format!("invalid alac cookie: {e}")))?;

    Ok(Layout {
        entry,
        sizes,
        stsc,
        chunks,
        mdat_start: mdat.start + mdat.header,
        mdat_end: mdat.end,
        media_time,
        media_duration,
        timescale,
        movie_timescale,
        elapsed_duration,
        sample_rate: info.sample_rate(),
        channels: info.channels(),
        bit_depth: info.bit_depth(),
    })
}

fn sample_offsets(layout: &Layout) -> Result<Vec<(usize, usize)>> {
    let mut out = Vec::with_capacity(layout.sizes.len());
    let mut si = 0usize;
    for (ci, &chunk) in layout.chunks.iter().enumerate() {
        let mut spc = 0u32;
        for &(first, n) in &layout.stsc {
            if ci as u32 + 1 >= first {
                spc = n;
            } else {
                break;
            }
        }
        if spc == 0 {
            return Err(err(format!("chunk {ci} has no stsc entry")));
        }
        let mut off = chunk;
        for _ in 0..spc {
            if si >= layout.sizes.len() {
                break;
            }
            let size = layout.sizes[si] as usize;
            let start = off as usize;
            let end = start.checked_add(size).ok_or_else(|| err("sample offset overflow"))?;
            if start < layout.mdat_start || end > layout.mdat_end {
                return Err(err(format!(
                    "sample {si} range [{start},{end}) outside mdat payload"
                )));
            }
            out.push((start, size));
            off += size as u64;
            si += 1;
        }
    }
    if si != layout.sizes.len() {
        return Err(err(format!(
            "sample table covers {si} of {} samples",
            layout.sizes.len()
        )));
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// ALAC -> FLAC
// ---------------------------------------------------------------------------

struct AlacSource<'a> {
    data: &'a [u8],
    packets: Vec<(usize, usize)>,
    decoder: alac::Decoder,
    pcm: Vec<i32>,
    current: Vec<i32>,
    current_pos: usize,
    next_packet: usize,
    skip: usize,
    remaining: usize,
    total_hint: usize,
    channels: usize,
    bit_depth: usize,
    sample_rate: usize,
    shift: u32,
    buf: Vec<i32>,
}

impl<'a> AlacSource<'a> {
    fn new(data: &'a [u8], layout: &Layout) -> Result<Self> {
        let packets = sample_offsets(layout)?;
        let cookie = layout
            .entry
            .alac_cookie
            .clone()
            .ok_or_else(|| err("missing alac cookie"))?;
        let info = alac::StreamInfo::from_cookie(&cookie)
            .or_else(|_| alac::StreamInfo::from_cookie(&cookie[4.min(cookie.len())..]))
            .map_err(|e| err(format!("invalid alac cookie: {e}")))?;
        let channels = info.channels() as usize;
        let pcm = vec![0i32; info.max_samples_per_packet() as usize];
        let skip = layout.media_time as usize;
        let total = if layout.media_duration > 0 {
            layout.media_duration as usize
        } else {
            packets.len() * info.max_frames_per_packet() as usize
        };
        let total = layout
            .elapsed_duration
            .map(|d| (d as usize).min(total))
            .unwrap_or(total);
        let remaining = total.saturating_sub(skip);
        Ok(AlacSource {
            data,
            packets,
            decoder: alac::Decoder::new(info),
            pcm,
            current: Vec::new(),
            current_pos: 0,
            next_packet: 0,
            skip,
            remaining,
            total_hint: remaining,
            channels,
            bit_depth: layout.bit_depth as usize,
            sample_rate: layout.sample_rate as usize,
            shift: 32u32.saturating_sub(layout.bit_depth as u32),
            buf: Vec::new(),
        })
    }

    fn fill(&mut self, block_size: usize) -> usize {
        let channels = self.channels;
        let cap = block_size * channels;
        self.buf.clear();
        while self.buf.len() < cap && self.remaining > 0 {
            if self.current_pos >= self.current.len() {
                if self.next_packet >= self.packets.len() {
                    break;
                }
                let (off, len) = self.packets[self.next_packet];
                self.next_packet += 1;
                match self.decoder.decode_packet::<i32>(&self.data[off..off + len], &mut self.pcm) {
                    Ok(samples) => {
                        self.current.clear();
                        self.current.extend_from_slice(samples);
                        self.current_pos = 0;
                    }
                    Err(_) => {
                        self.current.clear();
                        self.current_pos = 0;
                        continue;
                    }
                }
                if self.skip > 0 {
                    let frames = self.current.len() / channels;
                    let s = self.skip.min(frames);
                    self.current_pos = s * channels;
                    self.skip -= s;
                    if self.skip > 0 {
                        self.current.clear();
                        continue;
                    }
                }
            }
            let avail = (self.current.len() - self.current_pos) / channels;
            if avail == 0 {
                self.current_pos = self.current.len();
                continue;
            }
            let want = (cap - self.buf.len()) / channels;
            let take = avail.min(want).min(self.remaining);
            let end = self.current_pos + take * channels;
            let shift = self.shift;
            for &v in &self.current[self.current_pos..end] {
                self.buf.push(v >> shift);
            }
            self.current_pos = end;
            self.remaining -= take;
        }
        self.buf.len() / channels
    }
}

impl<'a> flacenc::source::Source for AlacSource<'a> {
    fn channels(&self) -> usize {
        self.channels
    }
    fn bits_per_sample(&self) -> usize {
        self.bit_depth
    }
    fn sample_rate(&self) -> usize {
        self.sample_rate
    }
    fn read_samples<F: flacenc::source::Fill>(
        &mut self,
        block_size: usize,
        dest: &mut F,
    ) -> std::result::Result<usize, flacenc::error::SourceError> {
        let frames = self.fill(block_size);
        dest.fill_interleaved(&self.buf)?;
        Ok(frames)
    }
    fn len_hint(&self) -> Option<usize> {
        Some(self.total_hint)
    }
}

fn encode_flac_bytes(data: &[u8]) -> Result<Vec<u8>> {
    use flacenc::component::BitRepr;
    use flacenc::error::Verify;

    let layout = parse_layout(data)?;
    let source = AlacSource::new(data, &layout)?;
    let config = flacenc::config::Encoder::default()
        .into_verified()
        .map_err(|e| err(format!("flac config: {e:?}")))?;
    let stream = flacenc::encode_with_fixed_block_size(&config, source, 4096)
        .map_err(|e| err(format!("flac encode: {e}")))?;
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream
        .write(&mut sink)
        .map_err(|e| err(format!("flac write: {e:?}")))?;
    Ok(sink.as_slice().to_vec())
}

/// Decode an ALAC progressive MP4 to FLAC and write it to `output`.
pub fn alac_to_flac_file(input: &str, output: &str) -> Result<()> {
    let data = fs::read(input)?;
    let flac = encode_flac_bytes(&data)?;
    fs::write(output, flac)?;
    Ok(())
}

/// Decode ALAC bytes (e.g. the result of fMP4 decryption) to FLAC.
pub fn alac_to_flac(data: &[u8]) -> Result<Vec<u8>> {
    encode_flac_bytes(data)
}
