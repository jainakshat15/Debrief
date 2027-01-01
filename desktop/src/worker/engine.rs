//! Speech to text on this computer. The sound is cut into pieces at quiet moments and each piece is read by itself, so
//! work can stop and go on at any piece without losing or repeating a word.
use super::audio::Block;
use serde::{Deserialize, Serialize};
use sherpa_onnx::{
    OfflineRecognizer, OfflineRecognizerConfig, OnlineRecognizer, OnlineRecognizerConfig,
};
use std::{borrow::Cow, io::Read, path::Path};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    NemotronLive,
    Parakeet,
    TinyAsr,
}

/// A sentence or so: its words with the second each one starts at.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct Segment {
    pub start: f64,
    pub end: f64,
    pub words: Vec<(f64, String)>,
}

/// A stretch of sound to read. The next piece begins where it ends.
pub struct Piece {
    pub begin: f64,
    pub end: f64,
    rate: i32,
    samples: Vec<f32>,
}

/// What a model says about one piece: the text, and its bits with their second (from the start of the piece) if known.
struct Heard {
    text: String,
    tokens: Vec<String>,
    times: Option<Vec<f32>>,
}

enum Model {
    Live(OnlineRecognizer),
    Whole(OfflineRecognizer),
    Packs(Box<Packs>),
}

/// One small model per language.
struct Packs {
    hi: Option<tinyasr::Models>,
    en: Option<tinyasr::Models>,
}

/// The model for Hindi writes English words in English letters. When (nearly) everything is, the speech was English.
fn all_english(words: &Words) -> bool {
    let hindi = words.iter().filter(|w| w.1.contains(|c| ('\u{900}'..='\u{97f}').contains(&c))).count();
    !words.is_empty() && (hindi as f64) < 0.15 * words.len() as f64
}

fn unzip(path: &Path) -> Result<Vec<u8>, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("model file missing: {e}"))?;
    let mut bytes = vec![];
    flate2::read::GzDecoder::new(std::io::BufReader::new(file)).read_to_end(&mut bytes).map_err(|e| format!("model file damaged: {e}"))?;
    Ok(bytes)
}

impl Packs {
    /// Only what this language needs; "auto" needs everything.
    fn load(dir: &Path, language: &str) -> Result<Self, String> {
        let vad = unzip(&dir.join("silero_vad.onnx.gz"))?;
        let pack = |wanted: bool, name: &str| -> Result<Option<tinyasr::Models>, String> {
            if !wanted {
                return Ok(None);
            }
            Ok(Some(tinyasr::Models::load(tinyasr::Files { asr: &unzip(&dir.join(name))?, vad: &vad })?))
        };
        Ok(Self { hi: pack(language != "en", "hi-mr-ur.tzf.gz")?, en: pack(language != "hi", "en-ru-uk.tzf.gz")? })
    }

    /// The words with the second they start at. Measured on real classes that mix Hindi and English: for Hindi the plain
    /// way of reading loses far fewer sentences than weighing several readings (`beam`); for English that one is a little
    /// better. `again`: the other way, for a part where the first one heard nothing.
    fn hear(&self, sound: &[f32], again: bool) -> Words {
        let read = |pack: &tinyasr::Models, language: &str, plain: bool| -> Words {
            let beam = if plain { 1 } else { tinyasr::DEFAULT_BEAM };
            let Ok(mut reading) = tinyasr::Transcription::new(pack, language, beam) else { return vec![] };
            reading.push(sound);
            reading.finish();
            reading.flatten().map(|w| (w.start as f64, w.text)).collect()
        };
        let english = || self.en.as_ref().map(|en| read(en, "en", again)).unwrap_or_default();
        let Some(hi) = &self.hi else { return english() };
        let words = read(hi, "hi", !again);
        if all_english(&words) {
            let better = english();
            if !better.is_empty() {
                return better;
            }
        }
        words
    }
}

fn at_16k(samples: &[f32], rate: usize) -> Cow<'_, [f32]> {
    if rate == 16_000 {
        return samples.into();
    }
    tinyasr::lid::resample(samples, rate as u32, 16_000).into()
}

fn find(dir: &Path, part: &str) -> Result<Option<String>, String> {
    let mut names: Vec<_> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.contains(part) && (n.ends_with(".onnx") || n.ends_with(".txt")))
        .collect();
    // The small (int8) version when both are there.
    names.sort_by_key(|n| (!n.contains("int8"), n.clone()));
    Ok(names.first().map(|n| dir.join(n).to_string_lossy().into_owned()))
}

pub fn load(kind: Kind, dir: &Path, language: &str) -> Result<Reader, String> {
    let file = |part: &str| find(dir, part)?.ok_or(format!("model file missing: {part}")).map(Some);
    match kind {
        Kind::NemotronLive => {
            let mut c = OnlineRecognizerConfig::default();
            c.model_config.transducer.encoder = file("encoder")?;
            c.model_config.transducer.decoder = file("decoder")?;
            c.model_config.transducer.joiner = file("joiner")?;
            c.model_config.tokens = file("tokens")?;
            c.model_config.num_threads = 1; // pieces are read side by side instead: see `work`
            c.decoding_method = Some("greedy_search".into());
            let recognizer = OnlineRecognizer::create(&c).ok_or("the model could not be loaded")?;
            Ok(Reader { model: Model::Live(recognizer), language: language.into(), longest: 20.0 })
        }
        Kind::TinyAsr => {
            let packs = Packs::load(dir, language)?;
            Ok(Reader { model: Model::Packs(Box::new(packs)), language: language.into(), longest: 20.0 })
        }
        Kind::Parakeet => {
            let mut c = OfflineRecognizerConfig::default();
            c.model_config.tokens = file("tokens")?;
            c.model_config.num_threads = 1; // pieces are read side by side instead: see `work`
            c.decoding_method = Some("greedy_search".into());
            c.model_config.transducer.encoder = file("encoder")?;
            c.model_config.transducer.decoder = file("decoder")?;
            c.model_config.transducer.joiner = file("joiner")?;
            c.model_config.model_type = Some("nemo_transducer".into());
            let recognizer = OfflineRecognizer::create(&c).ok_or("the model could not be loaded")?;
            // Short: with longer pieces this model skips whole sentences now and then.
            Ok(Reader { model: Model::Whole(recognizer), language: language.into(), longest: 14.0 })
        }
    }
}

/// Model pieces ("▁hel", "lo") → words with their start time.
fn words(tokens: &[String], times: &[f32], offset: f64) -> Vec<(f64, String)> {
    let mut out: Vec<(f64, String)> = vec![];
    for (token, t) in tokens.iter().zip(times) {
        let starts = token.starts_with([' ', '▁']);
        let text = token.trim_matches([' ', '▁']);
        match out.last_mut() {
            Some(last) if !starts => last.1.push_str(text),
            _ => out.push((offset + *t as f64, text.to_string())),
        }
    }
    out.retain(|w| !w.1.is_empty() && !(w.1.starts_with('<') && w.1.ends_with('>')));
    out
}

/// Shared by all reading threads: the model is in memory once.
pub struct Reader {
    model: Model,
    language: String,
    /// The longest piece the model reads well, in seconds.
    pub longest: f64,
}

/// Cuts the sound into pieces at quiet moments.
pub struct Cutter {
    longest: f64,
    buffer: Vec<f32>,
    rate: i32,
    begin: Option<f64>,
}

fn loudness(samples: &[f32]) -> f32 {
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len().max(1) as f32).sqrt()
}

/// Where to cut: the quietest 0.2 s in the second half.
pub fn quietest(samples: &[f32], rate: usize) -> usize {
    let window = (rate / 5).max(1);
    let from = samples.len() / 2;
    (from..samples.len().saturating_sub(window))
        .step_by((window / 2).max(1))
        .min_by(|a, b| loudness(&samples[*a..a + window]).total_cmp(&loudness(&samples[*b..b + window])))
        .map_or(samples.len(), |i| i + window / 2)
}

/// Quiet before and after the words: models miss a word that starts right at the edge.
const PAD: f64 = 0.4;

impl Cutter {
    pub fn new(longest: f64) -> Self {
        Self { longest, buffer: vec![], rate: 16_000, begin: None }
    }

    pub fn feed(&mut self, block: Block) -> Vec<Piece> {
        let mut pieces = vec![];
        let expected = self.begin.map(|b| b + self.buffer.len() as f64 / self.rate as f64);
        if expected.is_none_or(|e| (block.at - e).abs() > 0.5) {
            pieces = self.finish(); // a long hole in the recording: start counting afresh
            self.begin = Some(block.at);
        }
        self.rate = block.rate;
        self.buffer.extend(block.samples);
        while self.buffer.len() as f64 >= self.longest * self.rate as f64 {
            let max = (self.longest * self.rate as f64) as usize;
            let at = quietest(&self.buffer[..max], self.rate as usize);
            pieces.push(self.cut(at));
        }
        pieces
    }

    pub fn finish(&mut self) -> Vec<Piece> {
        if self.buffer.is_empty() {
            return vec![];
        }
        vec![self.cut(self.buffer.len())]
    }

    fn cut(&mut self, len: usize) -> Piece {
        let rest = self.buffer.split_off(len);
        let samples = std::mem::replace(&mut self.buffer, rest);
        let begin = self.begin.unwrap_or(0.0);
        let end = begin + samples.len() as f64 / self.rate as f64;
        self.begin = Some(end);
        Piece { begin, end, rate: self.rate, samples }
    }
}

/// The piece, louder if someone speaks softly; `None` for silence and steady hiss, which cost time and make some models
/// invent text.
fn audible(samples: &[f32], rate: usize) -> Option<Vec<f32>> {
    let mut levels: Vec<f32> = samples.chunks(rate / 10).map(loudness).collect();
    levels.sort_by(f32::total_cmp);
    let (quiet, normal, loudest) = (levels[levels.len() / 10], levels[levels.len() * 9 / 10], *levels.last()?);
    // Speech goes up and down; hiss doesn't.
    if loudest < 0.0003 || (loudest < 0.002 && loudest < 2.0 * quiet) {
        return None;
    }
    let gain = (0.1 / normal.max(1e-6)).clamp(1.0, 50.0);
    Some(samples.iter().map(|s| (s * gain).clamp(-1.0, 1.0)).collect())
}

/// Stretches (seconds from the start of the piece) where someone clearly speaks but the model gave no words. Models
/// sometimes skip a sentence, or a whole piece.
fn missed(samples: &[f32], rate: usize, said: &[f64]) -> Vec<(f64, f64)> {
    let levels: Vec<f32> = samples.chunks(rate / 10).map(loudness).collect();
    let mut sorted = levels.clone();
    sorted.sort_by(f32::total_cmp);
    let normal = sorted.get(sorted.len() * 9 / 10).copied().unwrap_or(0.0);
    let loud = (normal / 4.0).max(0.004);
    let length = samples.len() as f64 / rate as f64;
    let mut out = vec![];
    let mut from = 0.0;
    for next in said.iter().copied().chain([length]) {
        let to = if next < length { next - 0.1 } else { length };
        let heard = levels.iter().take((to * 10.0).max(0.0) as usize).skip((from * 10.0) as usize).filter(|l| **l > loud).count();
        if to - from > 2.5 && heard >= 15 {
            out.push((from, to));
        }
        from = next + 0.7; // the word itself
    }
    out
}

type Words = Vec<(f64, String)>;

impl Reader {
    pub fn read(&self, piece: &Piece) -> Option<Segment> {
        let Piece { begin, end, rate, samples } = piece;
        let (begin, end, rate) = (*begin, *end, *rate as usize);
        let samples = &audible(samples, rate)?;
        let (mut words, timed) = self.hear(samples, rate, begin, PAD, false);
        if timed || words.is_empty() {
            let said: Vec<f64> = words.iter().map(|w| w.0 - begin).collect();
            for (from, to) in missed(samples, rate, &said) {
                let part = &samples[(from * rate as f64) as usize..((to * rate as f64) as usize).min(samples.len())];
                words.extend(self.hear_again(part, rate, begin + from));
            }
            words.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
        let start = words.first()?.0;
        let last = words.last()?.0.clamp(start, end.max(start)) + 0.6;
        Some(Segment { start, end: last, words })
    }

    /// Another go at a skipped part: with more quiet around it, then in two halves.
    fn hear_again(&self, samples: &[f32], rate: usize, begin: f64) -> Words {
        let (words, _) = self.hear(samples, rate, begin, 2.5 * PAD, true);
        if !words.is_empty() {
            return words;
        }
        let (a, b) = samples.split_at(quietest(samples, rate));
        let mut words = self.hear(a, rate, begin, PAD, true).0;
        words.extend(self.hear(b, rate, begin + a.len() as f64 / rate as f64, PAD, true).0);
        words
    }

    /// The words in this sound, and whether the model itself says when each one was spoken.
    fn hear(&self, samples: &[f32], rate: usize, begin: f64, pad: f64, again: bool) -> (Words, bool) {
        let end = begin + samples.len() as f64 / rate as f64;
        let quiet = vec![0.0; (pad * rate as f64) as usize];
        let sound = [&quiet[..], samples, &quiet].concat();
        let heard = match &self.model {
            Model::Packs(m) => {
                let mut words = m.hear(&at_16k(&sound, rate), again);
                words.iter_mut().for_each(|w| w.0 = (begin - pad + w.0).clamp(begin, end));
                return (words, true);
            }
            Model::Live(m) => {
                let stream = m.create_stream();
                stream.set_option("language", &self.language);
                stream.accept_waveform(rate as i32, &sound);
                stream.accept_waveform(rate as i32, &quiet); // it reads in pieces of half a second: push the last one through
                stream.input_finished();
                while m.is_ready(&stream) {
                    m.decode(&stream);
                }
                m.get_result(&stream).map(|r| Heard { text: r.text, tokens: r.tokens, times: r.timestamps })
            }
            Model::Whole(m) => {
                let stream = m.create_stream();
                stream.accept_waveform(rate as i32, &sound);
                m.decode(&stream);
                stream.get_result().map(|r| Heard { text: r.text, tokens: r.tokens, times: r.timestamps })
            }
        };
        let Some(heard) = heard else { return (vec![], false) };
        match heard.times {
            Some(t) if !t.is_empty() && t.len() == heard.tokens.len() => {
                let mut w = words(&heard.tokens, &t, begin - pad);
                w.iter_mut().for_each(|w| w.0 = w.0.clamp(begin, end));
                (w, true)
            }
            // No word times from this model: spread the words over the piece.
            _ => {
                let list: Vec<_> = heard.text.split_whitespace().collect();
                let step = (end - begin) / list.len().max(1) as f64;
                (list.iter().enumerate().map(|(i, w)| (begin + i as f64 * step, w.to_string())).collect(), false)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_pieces_into_words() {
        let t = ["▁Hel", "lo", ",", " दुनि", "या", "<en-US>"].map(String::from);
        let w = words(&t, &[0.0, 0.1, 0.2, 0.5, 0.6, 0.9], 10.0);
        assert_eq!(w[0], (10.0, "Hello,".into()));
        assert_eq!(w[1].1, "दुनिया<en-US>");
        assert_eq!(w.len(), 2);
    }

    #[test]
    fn tells_english_from_a_mix() {
        let said = |t: &str| all_english(&t.split(' ').map(|w| (0.0, w.to_string())).collect());
        assert!(said("Open the file and save it."));
        assert!(!said("इस file को open करें और save करें"));
        assert!(!said("Create पर click करें"));
        assert!(!all_english(&vec![]));
    }

    #[test]
    fn cuts_at_the_quiet_part() {
        let mut s = vec![0.5; 16_000 * 10];
        s[112_000..118_000].fill(0.0);
        let cut = quietest(&s, 16_000);
        assert!((112_000..118_000).contains(&cut), "{cut}");
    }

    #[test]
    fn hears_soft_speech_but_not_hiss() {
        let hiss = |level: f32| -> Vec<f32> { (0..80_000).map(|i| (i * 7919 % 2001) as f32 / 1000.0 * level - level).collect() };
        assert!(audible(&[0.0; 80_000], 16_000).is_none());
        assert!(audible(&hiss(0.0015), 16_000).is_none());
        let mut soft = hiss(0.0002);
        soft[20_000..60_000].iter_mut().enumerate().for_each(|(i, s)| *s += 0.002 * (i as f32 * 0.1).sin());
        let louder = audible(&soft, 16_000).unwrap();
        assert!(loudness(&louder[20_000..60_000]) > 0.05);
        let mut normal = soft.clone();
        normal.iter_mut().for_each(|s| *s *= 100.0);
        assert!(audible(&normal, 16_000).unwrap() == normal); // loud enough already
    }

    #[test]
    fn notices_speech_without_words() {
        let mut s = vec![0.1; 16_000 * 12];
        s[16_000 * 8..].fill(0.0);
        assert_eq!(missed(&s, 16_000, &[]), [(0.0, 12.0)]); // nothing at all
        assert_eq!(missed(&s, 16_000, &[0.2, 0.9, 6.0, 7.5]), [(1.6, 5.9)]); // a hole in the middle, quiet at the end
        assert!(missed(&s, 16_000, &[0.5, 2.5, 4.5, 6.5, 7.8]).is_empty()); // slow speech
        assert!(missed(&[0.001; 16_000 * 12], 16_000, &[]).is_empty()); // only hiss
    }
}
