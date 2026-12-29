//! Minimal ISO BMFF box tree plus typed views of the fragment boxes (tfhd / trun / trex).
//!
//! Only the containers that get edited are expanded; every other box keeps its original
//! payload bytes, so an unedited tree encodes back to the same bytes.
//! Ported from the `am-media` crate of am-hook (bmff.rs, frag.rs).

use crate::errors::RinhaError;

pub type Result<T> = std::result::Result<T, RinhaError>;
pub type FourCC = [u8; 4];

pub(crate) fn err(msg: impl Into<String>) -> RinhaError {
    RinhaError::Fmp4Error(msg.into())
}

/// Returns early with a formatted `fMP4 error`.
macro_rules! bail {
    ($($t:tt)*) => {
        return Err($crate::bmff::err(format!($($t)*)))
    };
}
pub(crate) use bail;

/// Prefixes an error with context while keeping it an `Fmp4Error`.
pub(crate) trait Context<T> {
    fn context(self, what: &str) -> Result<T>;
}

impl<T> Context<T> for Result<T> {
    fn context(self, what: &str) -> Result<T> {
        self.map_err(|e| match e {
            RinhaError::Fmp4Error(m) => RinhaError::Fmp4Error(format!("{what}: {m}")),
            other => other,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Atom {
    pub kind: FourCC,
    pub body: Body,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Body {
    /// Payload after the box header.
    Data(Vec<u8>),
    /// `head` holds the fields before the child boxes (e.g. stsd's entry count).
    Tree { head: Vec<u8>, children: Vec<Atom> },
}

/// Position of one box inside a byte buffer.
#[derive(Clone, Copy, Debug)]
pub struct Span {
    pub kind: FourCC,
    pub start: usize,
    pub header: usize,
    pub end: usize,
}

impl Span {
    pub fn payload(&self) -> std::ops::Range<usize> {
        self.start + self.header..self.end
    }
}

pub fn be16(b: &[u8], at: usize) -> u16 {
    u16::from_be_bytes([b[at], b[at + 1]])
}
pub fn be32(b: &[u8], at: usize) -> u32 {
    u32::from_be_bytes(b[at..at + 4].try_into().unwrap())
}
pub fn be64(b: &[u8], at: usize) -> u64 {
    u64::from_be_bytes(b[at..at + 8].try_into().unwrap())
}
pub fn put32(b: &mut [u8], at: usize, v: u32) {
    b[at..at + 4].copy_from_slice(&v.to_be_bytes());
}
pub fn put64(b: &mut [u8], at: usize, v: u64) {
    b[at..at + 8].copy_from_slice(&v.to_be_bytes());
}

pub fn fourcc(kind: &FourCC) -> String {
    String::from_utf8_lossy(kind).into_owned()
}

/// Reads a box header at `at`. `end` bounds the enclosing region.
pub fn header(data: &[u8], at: usize, end: usize) -> Result<Span> {
    if end - at < 8 {
        bail!("truncated box header");
    }
    let mut size = be32(data, at) as u64;
    let kind: FourCC = data[at + 4..at + 8].try_into().unwrap();
    let mut header = 8;
    if size == 1 {
        if end - at < 16 {
            bail!("truncated large box header");
        }
        size = be64(data, at + 8);
        header = 16;
    } else if size == 0 {
        size = (end - at) as u64;
    }
    if size < header as u64 || size > (end - at) as u64 {
        bail!("invalid {} box size {size}", fourcc(&kind));
    }
    Ok(Span { kind, start: at, header, end: at + size as usize })
}

/// Lists the boxes of `data[start..end]` without copying them.
pub fn spans(data: &[u8], start: usize, end: usize) -> Result<Vec<Span>> {
    let mut out = Vec::new();
    let mut at = start;
    while at < end {
        let s = header(data, at, end)?;
        at = s.end;
        out.push(s);
    }
    Ok(out)
}

/// Header size (bytes after the box header) before child boxes of an `AudioSampleEntry`.
/// SampleEntry (8) + AudioSampleEntry (20); QuickTime sound versions 1 and 2 add 16 and 36 bytes.
pub fn audio_sample_entry_head(payload: &[u8]) -> usize {
    match payload.get(8..10) {
        Some([0, 1]) => 44,
        Some([0, 2]) => 64,
        _ => 28,
    }
}

/// Bytes before the children of a container box, or `None` for a leaf.
fn container_head(kind: &FourCC, payload: &[u8]) -> Option<usize> {
    match kind {
        b"moov" | b"trak" | b"mdia" | b"minf" | b"stbl" | b"dinf" | b"edts" | b"mvex" | b"moof" | b"traf"
        | b"udta" | b"sinf" | b"schi" => Some(0),
        b"stsd" => Some(8),
        b"encv" => Some(78),
        b"enca" => Some(audio_sample_entry_head(payload)),
        // ISO meta has version/flags; a payload starting with "hdlr" is QuickTime meta (as in mp4ff).
        b"meta" => Some(if payload.starts_with(b"hdlr") { 0 } else { 4 }),
        _ => None,
    }
}

impl Atom {
    pub fn data(kind: &FourCC, payload: Vec<u8>) -> Atom {
        Atom { kind: *kind, body: Body::Data(payload) }
    }

    pub fn tree(kind: &FourCC, head: Vec<u8>, children: Vec<Atom>) -> Atom {
        Atom { kind: *kind, body: Body::Tree { head, children } }
    }

    pub fn from_span(data: &[u8], s: &Span) -> Result<Atom> {
        let payload = &data[s.payload()];
        match container_head(&s.kind, payload) {
            Some(head) if head <= payload.len() => {
                let children = spans(payload, head, payload.len())
                    .and_then(|list| list.iter().map(|c| Atom::from_span(payload, c)).collect::<Result<Vec<_>>>())
                    .context(&format!("{} children", fourcc(&s.kind)))?;
                Ok(Atom::tree(&s.kind, payload[..head].to_vec(), children))
            }
            Some(_) => bail!("truncated {} box", fourcc(&s.kind)),
            None => Ok(Atom::data(&s.kind, payload.to_vec())),
        }
    }

    pub fn size(&self) -> u64 {
        let payload = match &self.body {
            Body::Data(d) => d.len() as u64,
            Body::Tree { head, children } => head.len() as u64 + children.iter().map(Atom::size).sum::<u64>(),
        };
        if payload + 8 > u32::MAX as u64 {
            payload + 16
        } else {
            payload + 8
        }
    }

    pub fn encode(&self, out: &mut Vec<u8>) {
        let size = self.size();
        if size > u32::MAX as u64 {
            out.extend_from_slice(&1u32.to_be_bytes());
            out.extend_from_slice(&self.kind);
            out.extend_from_slice(&size.to_be_bytes());
        } else {
            out.extend_from_slice(&(size as u32).to_be_bytes());
            out.extend_from_slice(&self.kind);
        }
        match &self.body {
            Body::Data(d) => out.extend_from_slice(d),
            Body::Tree { head, children } => {
                out.extend_from_slice(head);
                for c in children {
                    c.encode(out);
                }
            }
        }
    }

    /// Payload of a leaf box (the `head` of a container).
    pub fn bytes(&self) -> &[u8] {
        match &self.body {
            Body::Data(d) => d,
            Body::Tree { head, .. } => head,
        }
    }

    pub fn bytes_mut(&mut self) -> &mut Vec<u8> {
        match &mut self.body {
            Body::Data(d) => d,
            Body::Tree { head, .. } => head,
        }
    }

    pub fn children(&self) -> &[Atom] {
        match &self.body {
            Body::Tree { children, .. } => children,
            Body::Data(_) => &[],
        }
    }

    pub fn children_mut(&mut self) -> &mut Vec<Atom> {
        match &mut self.body {
            Body::Tree { children, .. } => children,
            Body::Data(_) => panic!("{} is not a container", fourcc(&self.kind)),
        }
    }

    pub fn child(&self, kind: &FourCC) -> Option<&Atom> {
        self.children().iter().find(|c| &c.kind == kind)
    }

    pub fn child_mut(&mut self, kind: &FourCC) -> Option<&mut Atom> {
        match &mut self.body {
            Body::Tree { children, .. } => children.iter_mut().find(|c| &c.kind == kind),
            Body::Data(_) => None,
        }
    }

    pub fn all<'a>(&'a self, kind: &'a FourCC) -> impl Iterator<Item = &'a Atom> + 'a {
        self.children().iter().filter(move |c| &c.kind == kind)
    }

    /// Follows a path of child types.
    pub fn path(&self, path: &[&FourCC]) -> Option<&Atom> {
        path.iter().try_fold(self, |a, k| a.child(k))
    }

    pub fn path_mut(&mut self, path: &[&FourCC]) -> Option<&mut Atom> {
        path.iter().try_fold(self, |a, k| a.child_mut(k))
    }

    pub fn req(&self, path: &[&FourCC]) -> Result<&Atom> {
        self.path(path).ok_or_else(|| missing(path))
    }

    pub fn req_mut(&mut self, path: &[&FourCC]) -> Result<&mut Atom> {
        self.path_mut(path).ok_or_else(|| missing(path))
    }

    pub fn is_tree(&self) -> bool {
        matches!(self.body, Body::Tree { .. })
    }

    /// Full-box version of a leaf.
    pub fn version(&self) -> u8 {
        self.bytes().first().copied().unwrap_or(0)
    }
}

fn missing(path: &[&FourCC]) -> RinhaError {
    let names: Vec<String> = path.iter().map(|k| fourcc(k)).collect();
    err(format!("missing {} box", names.join("/")))
}

/// Bounds-checked reader for typed payload fields.
pub struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    pub fn new(b: &'a [u8]) -> Self {
        Reader { b, at: 0 }
    }
    pub fn left(&self) -> usize {
        self.b.len().saturating_sub(self.at)
    }
    pub fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        if self.left() < n {
            bail!("truncated box payload");
        }
        let s = &self.b[self.at..self.at + n];
        self.at += n;
        Ok(s)
    }
    pub fn u8(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn u16(&mut self) -> Result<u16> {
        Ok(be16(self.take(2)?, 0))
    }
    pub fn u32(&mut self) -> Result<u32> {
        Ok(be32(self.take(4)?, 0))
    }
    pub fn u64(&mut self) -> Result<u64> {
        Ok(be64(self.take(8)?, 0))
    }
}

/// Version + flags prefix of a full box payload.
pub fn version_flags(version: u8, flags: u32) -> [u8; 4] {
    ((version as u32) << 24 | (flags & 0x00ff_ffff)).to_be_bytes()
}

pub const TFHD_BASE_DATA_OFFSET: u32 = 0x01;
pub const TFHD_SAMPLE_DESCRIPTION_INDEX: u32 = 0x02;
pub const TFHD_DEFAULT_DURATION: u32 = 0x08;
pub const TFHD_DEFAULT_SIZE: u32 = 0x10;
pub const TFHD_DEFAULT_FLAGS: u32 = 0x20;

pub const TRUN_DATA_OFFSET: u32 = 0x01;
pub const TRUN_FIRST_SAMPLE_FLAGS: u32 = 0x04;
pub const TRUN_DURATION: u32 = 0x100;
pub const TRUN_SIZE: u32 = 0x200;
pub const TRUN_FLAGS: u32 = 0x400;
pub const TRUN_CTO: u32 = 0x800;

#[derive(Clone, Debug, Default)]
pub struct Tfhd {
    pub track_id: u32,
    pub base_data_offset: Option<u64>,
    pub description: Option<u32>,
    pub duration: Option<u32>,
    pub size: Option<u32>,
    pub sample_flags: Option<u32>,
}

impl Tfhd {
    pub fn parse_bytes(bytes: &[u8]) -> Result<Tfhd> {
        let mut r = Reader::new(bytes);
        let flags = r.u32()? & 0x00ff_ffff;
        let mut t = Tfhd { track_id: r.u32()?, ..Tfhd::default() };
        if flags & TFHD_BASE_DATA_OFFSET != 0 {
            t.base_data_offset = Some(r.u64()?);
        }
        if flags & TFHD_SAMPLE_DESCRIPTION_INDEX != 0 {
            t.description = Some(r.u32()?);
        }
        if flags & TFHD_DEFAULT_DURATION != 0 {
            t.duration = Some(r.u32()?);
        }
        if flags & TFHD_DEFAULT_SIZE != 0 {
            t.size = Some(r.u32()?);
        }
        if flags & TFHD_DEFAULT_FLAGS != 0 {
            t.sample_flags = Some(r.u32()?);
        }
        Ok(t)
    }

    pub fn parse(atom: &Atom) -> Result<Tfhd> {
        Self::parse_bytes(atom.bytes())
    }

    /// The tfhd of a traf (required).
    pub fn of_traf(traf: &Atom) -> Result<Tfhd> {
        Tfhd::parse(traf.child(b"tfhd").ok_or_else(|| err("traf has no tfhd"))?)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Trex {
    pub track_id: u32,
    pub description: u32,
    pub duration: u32,
    pub size: u32,
    pub flags: u32,
}

impl Trex {
    pub fn parse_bytes(bytes: &[u8]) -> Result<Trex> {
        let mut r = Reader::new(bytes);
        r.u32()?;
        Ok(Trex { track_id: r.u32()?, description: r.u32()?, duration: r.u32()?, size: r.u32()?, flags: r.u32()? })
    }

    pub fn parse(atom: &Atom) -> Result<Trex> {
        Self::parse_bytes(atom.bytes())
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Sample {
    pub flags: u32,
    pub duration: u32,
    pub size: u32,
    pub cto: i32,
}

#[derive(Clone, Debug, Default)]
pub struct Trun {
    pub flags: u32,
    pub data_offset: i32,
    pub samples: Vec<Sample>,
}

impl Trun {
    pub fn has(&self, flag: u32) -> bool {
        self.flags & flag != 0
    }

    /// Decodes only the fields the trun carries; see [`Trun::fill_defaults`].
    pub fn parse_bytes(b: &[u8]) -> Result<Trun> {
        let mut r = Reader::new(b);
        let flags = r.u32()? & 0x00ff_ffff;
        let count = r.u32()?;
        let per = [TRUN_DURATION, TRUN_SIZE, TRUN_FLAGS, TRUN_CTO].iter().filter(|&&f| flags & f != 0).count() as u64 * 4;
        let fixed = 8 + if flags & TRUN_DATA_OFFSET != 0 { 4 } else { 0 } + if flags & TRUN_FIRST_SAMPLE_FLAGS != 0 { 4 } else { 0 };
        if b.len() as u64 != fixed + per * count as u64 {
            bail!("trun: expected size {}, got {}", fixed + per * count as u64 + 8, b.len() + 8);
        }
        if count > 1024 && per == 0 {
            bail!("trun: sampleCount {count} is big but no sample data present");
        }
        let mut t = Trun { flags, ..Trun::default() };
        if flags & TRUN_DATA_OFFSET != 0 {
            t.data_offset = r.u32()? as i32;
        }
        let first = if flags & TRUN_FIRST_SAMPLE_FLAGS != 0 { Some(r.u32()?) } else { None };
        t.samples.reserve(count as usize);
        for i in 0..count {
            let mut s = Sample::default();
            if flags & TRUN_DURATION != 0 {
                s.duration = r.u32()?;
            }
            if flags & TRUN_SIZE != 0 {
                s.size = r.u32()?;
            }
            if flags & TRUN_FLAGS != 0 {
                s.flags = r.u32()?;
            } else if let (Some(f), 0) = (first, i) {
                s.flags = f;
            }
            if flags & TRUN_CTO != 0 {
                s.cto = r.u32()? as i32;
            }
            t.samples.push(s);
        }
        Ok(t)
    }

    /// Decodes only the fields the trun carries; see [`Trun::fill_defaults`].
    pub fn parse(atom: &Atom) -> Result<Trun> {
        Self::parse_bytes(atom.bytes())
    }

    /// Fills fields absent from the trun from tfhd, then trex.
    pub fn fill_defaults(&mut self, tfhd: &Tfhd, trex: Option<&Trex>) {
        let duration = tfhd.duration.or(trex.map(|t| t.duration)).unwrap_or(0);
        let size = tfhd.size.or(trex.map(|t| t.size)).unwrap_or(0);
        let flags = tfhd.sample_flags.or(trex.map(|t| t.flags)).unwrap_or(0);
        let (has_dur, has_size, has_flags, has_first) =
            (self.has(TRUN_DURATION), self.has(TRUN_SIZE), self.has(TRUN_FLAGS), self.has(TRUN_FIRST_SAMPLE_FLAGS));
        for (i, s) in self.samples.iter_mut().enumerate() {
            if !has_dur {
                s.duration = duration;
            }
            if !has_size {
                s.size = size;
            }
            if !has_flags && (i > 0 || !has_first) {
                s.flags = flags;
            }
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Sbgp {
    pub version: u8,
    pub flags: u32,
    pub grouping_type: FourCC,
    pub parameter: u32,
    pub counts: Vec<u32>,
    pub indices: Vec<u32>,
}

impl Sbgp {
    pub fn parse_bytes(bytes: &[u8]) -> Result<Sbgp> {
        let mut r = Reader::new(bytes);
        let vf = r.u32()?;
        let version = (vf >> 24) as u8;
        let mut s = Sbgp { version, flags: vf & 0x00ff_ffff, ..Sbgp::default() };
        s.grouping_type = r.take(4)?.try_into().unwrap();
        if version == 1 {
            s.parameter = r.u32()?;
        }
        let n = r.u32()?;
        s.counts.reserve(n as usize);
        s.indices.reserve(n as usize);
        for _ in 0..n {
            s.counts.push(r.u32()?);
            s.indices.push(r.u32()?);
        }
        Ok(s)
    }

    pub fn parse(atom: &Atom) -> Result<Sbgp> {
        Self::parse_bytes(atom.bytes())
    }

    pub fn encode(&self) -> Atom {
        let mut b = version_flags(self.version, self.flags).to_vec();
        b.extend_from_slice(&self.grouping_type);
        if self.version == 1 {
            b.extend_from_slice(&self.parameter.to_be_bytes());
        }
        b.extend_from_slice(&(self.counts.len() as u32).to_be_bytes());
        for (c, i) in self.counts.iter().zip(&self.indices) {
            b.extend_from_slice(&c.to_be_bytes());
            b.extend_from_slice(&i.to_be_bytes());
        }
        Atom::data(b"sbgp", b)
    }
}

/// Grouping type of an `sgpd` box payload (bytes 4..8).
pub fn sgpd_grouping_type_bytes(bytes: &[u8]) -> Option<FourCC> {
    bytes.get(4..8).map(|b| b.try_into().unwrap())
}

/// Grouping type of an `sgpd` box (payload bytes 4..8).
pub fn sgpd_grouping_type(atom: &Atom) -> Option<FourCC> {
    sgpd_grouping_type_bytes(atom.bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn leaf(kind: &FourCC, payload: &[u8]) -> Vec<u8> {
        let mut v = ((payload.len() + 8) as u32).to_be_bytes().to_vec();
        v.extend_from_slice(kind);
        v.extend_from_slice(payload);
        v
    }

    #[test]
    fn round_trips_and_expands_containers() {
        let mut stsd = vec![0, 0, 0, 0, 0, 0, 0, 1];
        stsd.extend(leaf(b"alac", &[0; 16]));
        let mut stbl = leaf(b"stsd", &stsd);
        stbl.extend(leaf(b"stts", &[0; 8]));
        let moov = leaf(b"moov", &leaf(b"stbl", &stbl));
        let s = header(&moov, 0, moov.len()).unwrap();
        let atom = Atom::from_span(&moov, &s).unwrap();
        let stsd = atom.req(&[b"stbl", b"stsd"]).unwrap();
        assert_eq!(stsd.bytes().len(), 8);
        assert_eq!(stsd.children()[0].kind, *b"alac");
        let mut out = Vec::new();
        atom.encode(&mut out);
        assert_eq!(out, moov);
    }

    #[test]
    fn rejects_boxes_past_their_parent() {
        let mut bad = leaf(b"moov", &leaf(b"trak", &[]));
        bad[11] = 40;
        let s = header(&bad, 0, bad.len()).unwrap();
        assert!(Atom::from_span(&bad, &s).is_err());
    }
}
