//! Reads the sound of a recording (WebM, MP4, MP3, WAV, OGG, FLAC) as mono blocks on the recording's own clock.
use std::{fs::File, path::Path};
use symphonia::core::{
    codecs::audio::{well_known::CODEC_ID_OPUS, AudioDecoder, AudioDecoderOptions},
    errors::Error,
    formats::{probe::Hint, FormatReader, TrackType},
    io::MediaSourceStream,
    units::{TimeBase, Timestamp},
};
use unsafe_libopus::{opus_decode_float, opus_decoder_create, opus_decoder_destroy, opus_packet_get_nb_samples, OpusDecoder};

const OPUS_RATE: i32 = 16_000;
/// The longest Opus packet is 120 ms.
const OPUS_FRAMES: usize = OPUS_RATE as usize * 120 / 1000;
/// Going on in the middle: decoders need a little sound before that point to be back in shape. It isn't used.
const WARM_UP: f64 = 2.0;

struct Opus {
    decoder: *mut OpusDecoder,
    out: Vec<f32>,
}

impl Opus {
    fn new() -> Result<Self, String> {
        let mut error = 0;
        // Safety: plain constructor; the pointer is checked and freed in `drop`. One channel mixes stereo down.
        let decoder = unsafe { opus_decoder_create(OPUS_RATE, 1, &mut error) };
        if decoder.is_null() || error != 0 {
            return Err(format!("opus decoder: {error}"));
        }
        Ok(Self { decoder, out: vec![0.0; OPUS_FRAMES] })
    }
    fn decode(&mut self, packet: &[u8]) -> &[f32] {
        // Safety: `out` holds the largest possible packet, and the lengths passed match both buffers.
        let n = unsafe {
            opus_decode_float(self.decoder, packet.as_ptr(), packet.len() as i32, self.out.as_mut_ptr(), OPUS_FRAMES as i32, 0)
        };
        &self.out[..n.max(0) as usize] // a damaged packet is a short silence, not the end
    }
}
impl Drop for Opus {
    fn drop(&mut self) {
        // Safety: created in `new`, freed once.
        unsafe { opus_decoder_destroy(self.decoder) }
    }
}

/// How long a packet lasts, without decoding it.
fn opus_seconds(packet: &[u8]) -> f64 {
    if packet.is_empty() {
        return 0.0;
    }
    // Safety: reads only the header of the packet, within the given length.
    let n = unsafe { opus_packet_get_nb_samples(packet.as_ptr(), packet.len() as i32, OPUS_RATE) };
    n.max(0) as f64 / OPUS_RATE as f64
}

enum Decoder {
    Opus(Opus),
    Other(Box<dyn AudioDecoder>),
}

pub struct Block {
    pub at: f64,
    pub rate: i32,
    pub samples: Vec<f32>,
}

pub struct Audio {
    format: Box<dyn FormatReader>,
    decoder: Decoder,
    track: u32,
    base: Option<TimeBase>,
    /// Where the next block should begin if nothing is missing.
    clock: Option<f64>,
    pub duration: Option<f64>,
    skip_to: f64,
    scratch: Vec<f32>,
}

impl Audio {
    /// `from`: seconds to skip (after a pause or a crash).
    pub fn open(path: &Path, from: f64) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());
        let format = symphonia::default::get_probe()
            .probe(&Hint::new(), mss, Default::default(), Default::default())
            .map_err(|e| format!("unreadable file: {e}"))?;
        let track = format.default_track(TrackType::Audio).ok_or("no sound in this file")?;
        let params = track.codec_params.as_ref().and_then(|p| p.audio()).ok_or("unknown sound format")?;
        let decoder = if params.codec == CODEC_ID_OPUS {
            Decoder::Opus(Opus::new()?)
        } else {
            Decoder::Other(
                symphonia::default::get_codecs()
                    .make_audio_decoder(params, &AudioDecoderOptions::default())
                    .map_err(|e| format!("unknown sound format: {e}"))?,
            )
        };
        let base = track.time_base;
        let duration = base
            .zip(track.duration)
            .and_then(|(b, d)| b.calc_time(Timestamp::new(d.get() as i64)))
            .map(|t| t.as_secs_f64())
            .filter(|d| *d > 0.0);
        let id = track.id;
        Ok(Self { decoder, track: id, base, clock: None, duration, skip_to: from, format, scratch: vec![] })
    }

    /// The next bit of sound, or `None` at the end. Gaps in the recording come back as silence so times stay right.
    pub fn next(&mut self) -> Result<Option<Block>, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(Some(p)) => p,
                Ok(None) | Err(Error::ResetRequired) => return Ok(None),
                // A recording cut off in the middle (power loss, half an upload) ends here.
                Err(Error::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
                Err(Error::DecodeError(_)) => continue,
                Err(e) => return Err(e.to_string()),
            };
            if packet.track_id != self.track {
                continue;
            }
            let stamp = self.base.and_then(|b| b.calc_time(packet.pts)).map(|t| t.as_secs_f64());
            let at = stamp.or(self.clock).unwrap_or(0.0).max(0.0);
            if at < self.skip_to - WARM_UP {
                // Reading past is quick; only decoding costs time. The clock counts on exactly as if we had decoded, so
                // the pieces after a stop are cut at the same places as without one.
                let length = match &self.decoder {
                    Decoder::Opus(_) => opus_seconds(&packet.data),
                    Decoder::Other(_) => {
                        let ticks = Timestamp::new(packet.dur.get() as i64);
                        self.base.and_then(|b| b.calc_time(ticks)).map_or(0.0, |t| t.as_secs_f64())
                    }
                };
                self.clock = (length > 0.0).then(|| match self.clock {
                    Some(c) if (at - c).abs() <= 0.3 => c + length,
                    _ => at + length,
                });
                continue;
            }
            let (rate, samples) = match &mut self.decoder {
                Decoder::Opus(o) => (OPUS_RATE, o.decode(&packet.data).to_vec()),
                Decoder::Other(d) => match d.decode(&packet) {
                    Ok(buf) => {
                        let channels = buf.spec().channels().count().max(1);
                        buf.copy_to_vec_interleaved(&mut self.scratch);
                        let mono = self.scratch.chunks(channels).map(|c| c.iter().sum::<f32>() / channels as f32).collect();
                        (buf.spec().rate() as i32, mono)
                    }
                    Err(Error::DecodeError(_) | Error::IoError(_)) => continue,
                    Err(e) => return Err(e.to_string()),
                },
            };
            if samples.is_empty() {
                continue;
            }
            let length = samples.len() as f64 / rate as f64;
            // Browser clocks wobble by a few ms per packet: follow our own count unless something is really missing.
            let expected = self.clock.unwrap_or(at);
            let gap = at - expected;
            let (at, mut samples) = if gap > 0.3 && gap < 6.0 * 3600.0 {
                let mut padded = vec![0.0; (gap.min(30.0) * rate as f64) as usize];
                let begin = at - padded.len() as f64 / rate as f64;
                padded.extend(samples);
                (begin, padded)
            } else if gap.abs() > 0.3 {
                (at, samples)
            } else {
                (expected, samples)
            };
            self.clock = Some(if gap.abs() > 0.3 { stamp.unwrap_or(at) } else { expected } + length);
            // Begin at exactly the asked moment: no sound is heard twice.
            let early = ((self.skip_to - at) * rate as f64).round().max(0.0) as usize;
            if early >= samples.len() {
                continue;
            }
            samples.drain(..early);
            return Ok(Some(Block { at: at + early as f64 / rate as f64, rate, samples }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn samples(path: &Path, from: f64) -> (f64, Vec<f32>) {
        let mut audio = Audio::open(path, from).unwrap();
        let (mut begin, mut all) = (None, vec![]);
        while let Some(b) = audio.next().unwrap() {
            begin.get_or_insert(b.at);
            all.extend(b.samples);
        }
        (begin.unwrap(), all)
    }

    #[test]
    fn goes_on_at_exactly_the_same_sample() {
        let (rate, count) = (16_000u32, 16_000u32 * 10);
        let mut wav = b"RIFF".to_vec();
        wav.extend((36 + count * 2).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend([1u16, 1].map(u16::to_le_bytes).concat());
        wav.extend([rate, rate * 2].map(u32::to_le_bytes).concat());
        wav.extend([2u16, 16].map(u16::to_le_bytes).concat());
        wav.extend(b"data");
        wav.extend((count * 2).to_le_bytes());
        wav.extend((0..count).flat_map(|i| ((i * 7919 % 30_011) as i16).to_le_bytes()));
        let path = std::env::temp_dir().join(format!("debrief-audio-{}.wav", std::process::id()));
        std::fs::write(&path, wav).unwrap();
        let (_, whole) = samples(&path, 0.0);
        assert_eq!(whole.len(), count as usize);
        for skip in [1_600, 50_001, 96_123] {
            let (begin, rest) = samples(&path, skip as f64 / rate as f64);
            assert!((begin - skip as f64 / rate as f64).abs() < 1e-6, "{begin}");
            assert!(rest == whole[skip..], "different sound after {skip}");
        }
        std::fs::remove_file(&path).unwrap();
    }
}
