//! Downloads that continue where they stopped, and calls to Debrief.
use reqwest::{blocking::Client, header, StatusCode};
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

#[derive(Debug, PartialEq)]
pub enum Trouble {
    /// Try again by itself a bit later (no internet, busy server).
    Later(String),
    /// Trying again won't help until something changes.
    Final(String),
    SignedOut,
    /// Paused, removed or quitting.
    Stopped,
}
impl From<std::io::Error> for Trouble {
    fn from(e: std::io::Error) -> Self {
        match e.kind() {
            std::io::ErrorKind::StorageFull => Trouble::Final("The disk is full. Free some space, then try again.".into()),
            _ => Trouble::Later(format!("Couldn’t save to this computer ({e}).")),
        }
    }
}

const OFFLINE: &str = "No internet right now. It goes on by itself when you’re back online.";

pub fn client() -> Client {
    #[allow(deprecated)] // ring: small, and what the updater uses
    let _ = rustls::crypto::ring::default_provider().install_default(); // an error only means it is set already
    Client::builder()
        .user_agent(concat!("DebriefDesktop/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(60)) // for each read, not the whole download
        .build()
        .expect("the HTTP client only fails to build when TLS is missing from the app itself")
}

pub struct Download<'a> {
    pub url: &'a str,
    pub token: Option<&'a str>,
    pub to: &'a Path,
    pub size: u64,
    pub sha256: Option<&'a str>,
}

fn part(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".part");
    name.into()
}

fn sha256(path: &Path, stop: &dyn Fn() -> bool) -> Result<String, Trouble> {
    let (mut file, mut hash, mut buf) = (File::open(path)?, Sha256::new(), vec![0; 1 << 20]);
    loop {
        if stop() {
            return Err(Trouble::Stopped);
        }
        match file.read(&mut buf)? {
            0 => return Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect()),
            n => hash.update(&buf[..n]),
        }
    }
}

/// `progress` gets the bytes on disk. The finished file appears under its name only when it is complete.
pub fn download(http: &Client, d: &Download, progress: &dyn Fn(u64), stop: &dyn Fn() -> bool) -> Result<(), Trouble> {
    if d.size > 0 && fs::metadata(d.to).is_ok_and(|m| m.len() == d.size) {
        progress(d.size);
        return Ok(());
    }
    let temp = part(d.to);
    let mut have = fs::metadata(&temp).map_or(0, |m| m.len());
    if d.size > 0 && have > d.size {
        fs::remove_file(&temp)?;
        have = 0;
    }
    if d.size == 0 || have < d.size {
        let mut req = http.get(d.url);
        if have > 0 {
            req = req.header(header::RANGE, format!("bytes={have}-"));
        }
        if let Some(t) = d.token {
            req = req.bearer_auth(t);
        }
        let mut res = req.send().map_err(|_| Trouble::Later(OFFLINE.into()))?;
        match res.status() {
            StatusCode::PARTIAL_CONTENT => {}
            StatusCode::OK => have = 0, // the server starts from the beginning
            StatusCode::RANGE_NOT_SATISFIABLE => {
                fs::remove_file(&temp)?;
                return Err(Trouble::Later("Starting the download again.".into()));
            }
            StatusCode::NOT_FOUND | StatusCode::GONE => return Err(Trouble::Final("The file isn’t there any more.".into())),
            s => return Err(Trouble::Later(format!("The download server is busy ({}).", s.as_u16()))),
        }
        let mut file = OpenOptions::new().create(true).append(have > 0).write(true).truncate(have == 0).open(&temp)?;
        let mut buf = vec![0; 256 * 1024];
        loop {
            if stop() {
                return Err(Trouble::Stopped);
            }
            let n = res.read(&mut buf).map_err(|_| Trouble::Later(OFFLINE.into()))?;
            if n == 0 {
                break;
            }
            file.write_all(&buf[..n])?;
            have += n as u64;
            progress(have);
        }
        file.sync_all()?;
    }
    if d.size > 0 && have != d.size {
        return Err(Trouble::Later("The download stopped early.".into()));
    }
    if let Some(want) = d.sha256 {
        if sha256(&temp, stop)? != want {
            fs::remove_file(&temp)?;
            return Err(Trouble::Later("The download was damaged. Getting it again.".into()));
        }
    }
    fs::rename(&temp, d.to)?;
    Ok(())
}

/// One call to Debrief as the signed-in teacher. `body` makes it a POST.
pub fn api<T: DeserializeOwned>(http: &Client, url: &str, cookies: Option<String>, body: Option<Vec<u8>>) -> Result<T, Trouble> {
    let cookies = cookies.ok_or(Trouble::SignedOut)?;
    let req = match body {
        Some(b) => http.post(url).header(header::CONTENT_TYPE, "application/json").body(b),
        None => http.get(url),
    };
    let res = req.header(header::COOKIE, cookies).send().map_err(|_| Trouble::Later(OFFLINE.into()))?;
    let status = res.status();
    let json: Option<serde_json::Value> = res.json().ok();
    if status.is_success() {
        return json
            .and_then(|mut j| serde_json::from_value(j["data"].take()).ok())
            .ok_or(Trouble::Later("Debrief answered in a way this app doesn’t know. Update the app.".into()));
    }
    let message = json
        .as_ref()
        .and_then(|j| j["error"]["message"].as_str())
        .unwrap_or("Debrief had a problem. Trying again in a moment.")
        .to_string();
    Err(match status.as_u16() {
        401 => Trouble::SignedOut,
        408 | 425 | 429 | 500.. => Trouble::Later(message),
        _ => Trouble::Final(message),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::BufRead, net::TcpListener, sync::atomic::{AtomicU64, Ordering}};

    /// Serves `data` with ranges; the first answer is cut off half way.
    fn server(data: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/f", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for (i, s) in listener.incoming().enumerate() {
                let mut s = s.unwrap();
                let mut from = 0usize;
                for line in std::io::BufReader::new(s.try_clone().unwrap()).lines() {
                    let line = line.unwrap().to_lowercase();
                    if let Some(r) = line.strip_prefix("range: bytes=") {
                        from = r.trim_end_matches('-').parse().unwrap();
                    }
                    if line.is_empty() {
                        break;
                    }
                }
                let body = &data[from..];
                let status = if from > 0 { "206 Partial Content" } else { "200 OK" };
                write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len()).unwrap();
                let end = if i == 0 { body.len() / 2 } else { body.len() };
                let _ = s.write_all(&body[..end]);
            }
        });
        url
    }

    #[test]
    fn continues_a_cut_download_and_checks_it() {
        let data: Vec<u8> = (0..900_000u32).map(|i| (i * 7) as u8).collect();
        let hash: String = Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect();
        let url = server(data.clone());
        let to = std::env::temp_dir().join(format!("debrief-dl-{}", std::process::id()));
        let _ = fs::remove_file(part(&to));
        let first = AtomicU64::new(0);
        let d = Download { url: &url, token: None, to: &to, size: data.len() as u64, sha256: Some(&hash) };
        assert!(matches!(download(&client(), &d, &|_| {}, &|| false), Err(Trouble::Later(_))));
        assert!(!to.exists());
        let seen = |n| {
            let _ = first.compare_exchange(0, n, Ordering::Relaxed, Ordering::Relaxed);
        };
        download(&client(), &d, &seen, &|| false).unwrap();
        assert!(first.load(Ordering::Relaxed) > 400_000, "went on from the middle");
        assert_eq!(fs::read(&to).unwrap(), data);
        fs::remove_file(&to).unwrap();

        let bad = Download { sha256: Some("00"), ..d };
        assert!(matches!(download(&client(), &bad, &|_| {}, &|| false), Err(Trouble::Later(_))));
        assert!(!to.exists() && !part(&to).exists());
        assert_eq!(download(&client(), &bad, &|_| {}, &|| true), Err(Trouble::Stopped));
        let _ = fs::remove_file(part(&to));
    }
}
