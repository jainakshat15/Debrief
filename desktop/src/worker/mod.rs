//! `debrief --transcribe <task.json>`: a separate, low-priority process that turns one recording into text.
//! It appends to a file after every sentence, so a pause, a crash or a shutdown costs a few seconds of work at most.
mod audio;
mod engine;

pub use engine::{Kind, Segment};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{mpsc, Mutex},
};

#[derive(Deserialize, Serialize)]
pub struct Task {
    pub media: PathBuf,
    pub model: PathBuf,
    pub kind: Kind,
    pub language: String,
    pub threads: i32,
    pub out: PathBuf,
}

/// One line of the output file.
#[derive(Debug, Default, Deserialize, Serialize)]
pub struct Line {
    pub at: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub segment: Option<Segment>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub done: bool,
}

/// What the app hears from this process, one JSON object per line.
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Message {
    Progress { at: f64, duration: Option<f64> },
    Failed { message: String },
    Done { duration: f64 },
}

fn say(m: &Message) {
    let mut out = std::io::stdout().lock();
    let _ = serde_json::to_writer(&mut out, m);
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}

/// Everything saved so far. A half-written last line (power loss) is dropped and cut off the file.
pub fn read_lines(path: &Path) -> std::io::Result<Vec<Line>> {
    let mut file = match OpenOptions::new().read(true).write(true).open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e),
    };
    let mut bytes = vec![];
    file.read_to_end(&mut bytes)?;
    let (mut lines, mut good) = (vec![], 0);
    for raw in bytes.split_inclusive(|b| *b == b'\n') {
        match (raw.ends_with(b"\n"), serde_json::from_slice(raw)) {
            (true, Ok(line)) => lines.push(line),
            _ => break,
        }
        good += raw.len() as u64;
    }
    if good != bytes.len() as u64 {
        file.set_len(good)?;
        file.seek(SeekFrom::End(0))?;
        file.sync_data()?;
    }
    Ok(lines)
}

fn append(file: &mut File, line: &Line) -> Result<(), String> {
    let mut text = serde_json::to_vec(line).map_err(|e| e.to_string())?;
    text.push(b'\n');
    file.write_all(&text).and_then(|_| file.sync_data()).map_err(|e| format!("can't save: {e}"))
}

fn work(task: &Task) -> Result<f64, String> {
    let saved = read_lines(&task.out).map_err(|e| e.to_string())?;
    if let Some(last) = saved.last().filter(|l| l.done) {
        return Ok(last.at);
    }
    let from = saved.last().map_or(0.0, |l| l.at);
    let mut out = OpenOptions::new().create(true).append(true).open(&task.out).map_err(|e| e.to_string())?;
    let mut audio = audio::Audio::open(&task.media, from)?;
    let duration = audio.duration;
    say(&Message::Progress { at: from, duration });
    let reader = engine::load(task.kind, &task.model, &task.language)?;
    let mut cutter = engine::Cutter::new(reader.longest);
    let threads = task.threads.max(1) as usize;

    // One thread per piece, instead of several threads on one piece: those would keep waiting for each other, which
    // burns a lot of power while the computer is busy with something else (like a class).
    let (give, pieces) = mpsc::sync_channel::<(usize, engine::Piece)>(threads);
    let pieces = Mutex::new(pieces);
    let (tell, texts) = mpsc::channel::<(usize, f64, Option<Segment>)>();
    std::thread::scope(|scope| {
        for _ in 0..threads {
            let (reader, pieces, tell) = (&reader, &pieces, tell.clone());
            scope.spawn(move || loop {
                let next = pieces.lock().map_or(None, |p| p.recv().ok());
                let Some((n, piece)) = next else { break };
                if tell.send((n, piece.end, reader.read(&piece))).is_err() {
                    break;
                }
            });
        }
        drop(tell);
        // Written strictly in order, so the file always says exactly how far we are.
        let writer = scope.spawn(move || -> Result<(), String> {
            let (mut early, mut next) = (BTreeMap::new(), 0);
            for (n, end, segment) in texts {
                early.insert(n, (end, segment));
                while let Some((at, segment)) = early.remove(&next) {
                    append(&mut out, &Line { at, segment, done: false })?;
                    say(&Message::Progress { at, duration });
                    next += 1;
                }
            }
            Ok(())
        });
        let (mut n, mut end) = (0, from);
        let mut feed = |list: Vec<engine::Piece>| {
            list.into_iter().all(|p| {
                (end, n) = (p.end, n + 1);
                give.send((n - 1, p)).is_ok()
            })
        };
        let mut read = || -> Result<(), String> {
            while let Some(block) = audio.next()? {
                if !feed(cutter.feed(block)) {
                    return Ok(()); // the writer or a reader gave up and says why below
                }
            }
            feed(cutter.finish());
            Ok(())
        };
        let read = read();
        drop(give);
        writer.join().map_err(|_| "the model stopped")??;
        read?;
        Ok(end)
    })
    .and_then(|end| {
        let done = read_lines(&task.out).map_err(|e| e.to_string())?.last().map_or(from, |l| l.at);
        if (done - end).abs() > 0.01 {
            return Err("some of the text is missing".into());
        }
        let mut out = OpenOptions::new().append(true).open(&task.out).map_err(|e| e.to_string())?;
        append(&mut out, &Line { at: end, segment: None, done: true })?;
        Ok(end)
    })
}

pub fn main(task: &str) -> i32 {
    lower_priority();
    // The app holds our input open; when it goes away (closed, crashed) we stop too.
    std::thread::spawn(|| {
        let _ = std::io::stdin().read_to_end(&mut vec![]);
        std::process::exit(3);
    });
    let result = std::fs::read(task)
        .map_err(|e| e.to_string())
        .and_then(|b| serde_json::from_slice::<Task>(&b).map_err(|e| e.to_string()))
        .and_then(|t| work(&t));
    match result {
        Ok(duration) => {
            say(&Message::Done { duration });
            0
        }
        Err(message) => {
            say(&Message::Failed { message });
            2
        }
    }
}

#[cfg(windows)]
pub fn lower_priority() {
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS};
    // Safety: changes only this process.
    unsafe { SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS) };
}
#[cfg(unix)]
pub fn lower_priority() {
    // Safety: changes only this process.
    unsafe { libc::nice(10) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_torn_last_line_is_dropped() {
        let path = std::env::temp_dir().join(format!("debrief-lines-{}", std::process::id()));
        std::fs::write(&path, b"{\"at\":1.5}\n{\"at\":3.0,\"segment\":{\"start\":1.0,\"end\":2.0,\"words\":[[1.0,\"hi\"]]}}\n{\"at\":4.").unwrap();
        assert_eq!(read_lines(&path).unwrap().len(), 2);
        let mut f = OpenOptions::new().append(true).open(&path).unwrap();
        append(&mut f, &Line { at: 5.0, segment: None, done: true }).unwrap();
        let lines = read_lines(&path).unwrap();
        assert_eq!((lines.len(), lines[2].at, lines[2].done), (3, 5.0, true));
        std::fs::remove_file(&path).unwrap();
    }
}
