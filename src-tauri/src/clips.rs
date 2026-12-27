//! Clips: runs the mpv that ships with the app as an encoder (core::clip
//! writes its command line), one clip at a time, and keeps the clips folder.
//!
//! The UI names each job with an id and follows it through `clip` events:
//! progress, then done (with the file) or an error.

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::Mutex;

use anime_tv_core::clip::{join_args, progress, ClipSpec};
use anime_tv_core::files::{free_path, safe_name};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::player::{self, EngineSettings, Player};

#[derive(Default)]
pub struct Clips {
    /// one encoder at a time: the video being watched must not stutter
    turn: tokio::sync::Mutex<()>,
    /// waiting or running: job id → what it reads
    jobs: Mutex<HashMap<String, String>>,
    running: Mutex<Option<Running>>,
}

struct Running {
    id: String,
    child: Child,
    part: PathBuf,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
enum Event {
    #[serde(rename = "progress")]
    Progress { id: String, progress: f64 },
    #[serde(rename = "done")]
    Done { id: String, path: String, size: u64 },
    #[serde(rename = "error")]
    Error { id: String, error: String },
}

const EXT: &[&str] = &["mp4", "webm", "gif", "webp", "mp3"];

fn is_clip(p: &Path) -> bool {
    p.is_absolute() && p.extension().and_then(|e| e.to_str()).is_some_and(|e| EXT.contains(&e))
}

/// Is `url` the local address of torrent `id`? (http://addr/s/token/id/…)
fn reads_torrent(url: &str, id: usize) -> bool {
    url.starts_with("http://127.0.0.1:") && url.split('/').nth(3) == Some("s") && url.split('/').nth(5) == Some(id.to_string().as_str())
}

impl Clips {
    /// Waits until no clip needs torrent `id`: closing the player right
    /// after asking for a clip must not take the video away from it.
    pub async fn wait_torrent(&self, id: usize) {
        loop {
            let busy = self.jobs.lock().map(|j| j.values().any(|u| reads_torrent(u, id))).unwrap_or(false);
            if !busy {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        }
    }

    /// On app exit: stop the encoder and leave no half-written file.
    pub fn shutdown(&self) {
        if let Ok(mut j) = self.jobs.lock() {
            j.clear();
        }
        if let Some(mut r) = self.running.lock().ok().and_then(|mut r| r.take()) {
            let _ = r.child.kill();
            let _ = r.child.wait();
            let _ = std::fs::remove_file(&r.part);
        }
    }

    fn waiting(&self, id: &str) -> bool {
        self.jobs.lock().map(|j| j.contains_key(id)).unwrap_or(false)
    }
}

/// Makes a clip of what is playing, or of `source` (a finished clip or a
/// downloaded video). Returns at once; `clip` events tell the rest.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn clip_make(
    app: AppHandle,
    player: State<'_, Player>,
    id: String,
    spec: ClipSpec,
    source: Option<String>,
    folder: String,
    name: String,
    settings: EngineSettings,
) -> Result<(), String> {
    spec.check()?;
    let input = match source {
        Some(p) if player::local_video(&p) => p,
        Some(_) => return Err("el vídeo ya no está en el disco".into()),
        None => player.playing_url().ok_or("no hay nada reproduciéndose")?,
    };
    let secs = spec.duration();
    let from = spec.start;
    let ext = spec.format.ext();
    let read = input.clone();
    start(app, id, input, folder, name, ext, settings, move |out| spec.args(&read, out), move |t| (t - from) / secs)
}

/// Joins finished clips into one MP4.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn clip_join(
    app: AppHandle,
    id: String,
    paths: Vec<String>,
    width: u32,
    height: u32,
    folder: String,
    name: String,
    settings: EngineSettings,
) -> Result<(), String> {
    if !(2..=100).contains(&paths.len()) {
        return Err("elige al menos dos clips".into());
    }
    if !paths.iter().all(|p| player::local_video(p)) {
        return Err("el vídeo ya no está en el disco".into());
    }
    // positions start again with each file: no overall progress
    start(app, id, String::new(), folder, name, "mp4", settings, move |out| join_args(&paths, out, width, height), |_| -1.0)
}

#[allow(clippy::too_many_arguments)]
fn start(
    app: AppHandle,
    id: String,
    input: String,
    folder: String,
    name: String,
    ext: &'static str,
    settings: EngineSettings,
    args: impl FnOnce(&str) -> Vec<String> + Send + 'static,
    fraction: impl Fn(f64) -> f64 + Send + 'static,
) -> Result<(), String> {
    let dir = player::clips_dir(&app, &settings)?.join(safe_name(&folder));
    std::fs::create_dir_all(&dir).map_err(|e| format!("no se pudo guardar el clip: {e}"))?;
    app.state::<Clips>().jobs.lock().map_err(|e| e.to_string())?.insert(id.clone(), input);
    tauri::async_runtime::spawn(async move {
        let clips = app.state::<Clips>();
        let _turn = clips.turn.lock().await;
        // cancelled while it waited
        if !clips.waiting(&id) {
            return;
        }
        let (app2, id2) = (app.clone(), id.clone());
        let r = tauri::async_runtime::spawn_blocking(move || encode(&app2, &id2, &dir, &safe_name(&name), ext, args, fraction)).await;
        // no longer listed: it was cancelled, and the UI already knows
        let wanted = clips.jobs.lock().map(|mut j| j.remove(&id).is_some()).unwrap_or(false);
        let event = match r.map_err(|e| e.to_string()).and_then(|r| r) {
            Ok(path) => {
                let _ = app.asset_protocol_scope().allow_file(&path);
                let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                Event::Done { id, path: path.to_string_lossy().into_owned(), size }
            }
            Err(error) => Event::Error { id, error },
        };
        if wanted {
            let _ = app.emit("clip", event);
        }
    });
    Ok(())
}

fn encode(
    app: &AppHandle,
    id: &str,
    dir: &Path,
    stem: &str,
    ext: &str,
    args: impl FnOnce(&str) -> Vec<String>,
    fraction: impl Fn(f64) -> f64,
) -> Result<PathBuf, String> {
    let clips = app.state::<Clips>();
    let part = dir.join(format!("{}.part", safe_name(id)));
    let mut cmd = std::process::Command::new(player::mpv_path(app));
    cmd.args(args(&part.to_string_lossy())).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    player::no_console(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("no se pudo abrir mpv: {e}"))?;
    let (out, err) = (child.stdout.take(), child.stderr.take());
    *clips.running.lock().map_err(|e| e.to_string())? = Some(Running { id: id.into(), child, part: part.clone() });
    // cancelled between the check and now
    if !clips.waiting(id) {
        stop(&clips, id);
    }

    // both pipes have to be drained; the status may come through either
    let other = std::thread::spawn(move || out.map(|o| read_lines(o, |_| {})).unwrap_or_default());
    let mut sent = std::time::Instant::now();
    let tail = err
        .map(|e| {
            read_lines(e, |t| {
                if sent.elapsed().as_millis() >= 250 {
                    sent = std::time::Instant::now();
                    let _ = app.emit("clip", Event::Progress { id: id.into(), progress: fraction(t).min(1.0) });
                }
            })
        })
        .unwrap_or_default();
    let log = [other.join().unwrap_or_default(), tail].concat();

    let ended = clips.running.lock().map_err(|e| e.to_string())?.take();
    let ok = ended.is_some_and(|mut r| r.child.wait().is_ok_and(|s| s.success()));
    if !ok || !std::fs::metadata(&part).is_ok_and(|m| m.len() > 0) {
        let _ = std::fs::remove_file(&part);
        let why = log.iter().rev().find(|l| l.to_lowercase().contains("error") || l.contains("ailed")).or(log.last()).cloned().unwrap_or_default();
        return Err(format!("no se pudo crear el clip: {why}"));
    }
    let dest = free_path(dir, stem, ext);
    std::fs::rename(&part, &dest).map_err(|e| format!("no se pudo guardar el clip: {e}"))?;
    Ok(dest)
}

/// Reads mpv's output until it ends: positions go to `on_pos`, the last
/// other lines are returned (to explain a failure).
fn read_lines(mut r: impl Read, mut on_pos: impl FnMut(f64)) -> Vec<String> {
    let (mut buf, mut line, mut tail) = ([0u8; 4096], Vec::new(), Vec::new());
    while let Ok(n) = r.read(&mut buf) {
        if n == 0 {
            break;
        }
        for &b in &buf[..n] {
            if b != b'\n' && b != b'\r' {
                line.push(b);
                continue;
            }
            let s = String::from_utf8_lossy(&line).trim().to_string();
            line.clear();
            if let Some(t) = progress(&s) {
                on_pos(t);
            } else if !s.is_empty() && !s.contains("CLIP ") {
                tail.push(s);
                if tail.len() > 20 {
                    tail.remove(0);
                }
            }
        }
    }
    tail
}

fn stop(clips: &Clips, id: &str) {
    if let Ok(mut r) = clips.running.lock() {
        if let Some(r) = r.as_mut().filter(|r| r.id == id) {
            let _ = r.child.kill();
        }
    }
}

/// Cancels a clip that waits or is being made.
#[tauri::command]
pub fn clip_cancel(clips: State<'_, Clips>, id: String) {
    if let Ok(mut j) = clips.jobs.lock() {
        j.remove(&id);
    }
    stop(&clips, &id);
}

/// Sizes of clips on disk (None = gone), and lets the UI show them.
#[tauri::command]
pub fn clip_files(app: AppHandle, paths: Vec<String>) -> Vec<Option<u64>> {
    paths
        .iter()
        .map(PathBuf::from)
        .map(|p| {
            let m = std::fs::metadata(&p).ok().filter(|m| m.is_file() && is_clip(&p))?;
            app.asset_protocol_scope().allow_file(&p).ok()?;
            Some(m.len())
        })
        .collect()
}

/// The file, if it is a clip inside the clips folder (the chosen one or the
/// default): nothing else is renamed or deleted from here.
fn own_clip(app: &AppHandle, path: &str, settings: &EngineSettings) -> Result<Option<PathBuf>, String> {
    let Ok(file) = PathBuf::from(path).canonicalize() else { return Ok(None) };
    let dirs = [player::clips_dir(app, settings), player::clips_dir(app, &EngineSettings::default())];
    let inside = dirs.into_iter().flatten().filter_map(|d| d.canonicalize().ok()).any(|d| file.starts_with(d));
    if inside && file.is_file() && is_clip(&file) {
        return Ok(Some(PathBuf::from(path)));
    }
    Err("este clip está fuera de tu carpeta de clips: cámbialo desde el explorador".into())
}

#[tauri::command]
pub fn clip_delete(app: AppHandle, path: String, settings: EngineSettings) -> Result<(), String> {
    let Some(file) = own_clip(&app, &path, &settings)? else { return Ok(()) };
    std::fs::remove_file(&file).map_err(|e| e.to_string())?;
    // the title's folder, once empty
    if let Some(p) = file.parent().filter(|p| player::clips_dir(&app, &settings).is_ok_and(|d| d != **p)) {
        let _ = std::fs::remove_dir(p);
    }
    Ok(())
}

/// Renames the file of a clip; returns its new path.
#[tauri::command]
pub fn clip_rename(app: AppHandle, path: String, name: String, settings: EngineSettings) -> Result<String, String> {
    let file = own_clip(&app, &path, &settings)?.ok_or("el clip ya no está en el disco")?;
    let stem = safe_name(&name);
    if file.file_stem().is_some_and(|s| s.to_string_lossy() == stem) {
        return Ok(path);
    }
    let (dir, ext) = (file.parent().ok_or("clip no válido")?, file.extension().unwrap_or_default().to_string_lossy());
    let to = free_path(dir, &stem, &ext);
    std::fs::rename(&file, &to).map_err(|e| e.to_string())?;
    let _ = app.asset_protocol_scope().allow_file(&to);
    Ok(to.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn which_torrent() {
        assert!(reads_torrent("http://127.0.0.1:4000/s/abc/7/2/a.mkv", 7));
        assert!(!reads_torrent("http://127.0.0.1:4000/s/abc/7/2/a.mkv", 2));
        assert!(!reads_torrent("https://x.org/s/abc/7/2/a.mkv", 7));
        assert!(!reads_torrent("C:\\Videos\\a.mkv", 7));
    }

    #[test]
    fn output_lines() {
        let mut seen = vec![];
        let tail = read_lines(&b"hello\nCLIP 1.5\rCLIP \rCLIP 2.0\r\nError: x\n"[..], |t| seen.push(t));
        assert_eq!(seen, [1.5, 2.0]);
        assert_eq!(tail, ["hello", "Error: x"]);
    }
}
