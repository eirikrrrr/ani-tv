//! Playback: the torrent engine (core::torrent) started on first use, and the
//! mpv player on the engine's local URL.
//!
//! On Windows mpv is embedded in the app window: it draws into a child
//! window that covers the main window's client area (`--wid`), and the
//! controls live in a transparent, borderless window owned by the main one
//! (label `player-ui`) that follows it. The controls talk to mpv through its
//! JSON IPC (a named pipe); mpv's own keys, mouse and on-screen controller
//! are off. Elsewhere mpv opens in its own window (same IPC, no overlay).
//!
//! mpv ships next to the app on Windows (bundled from the CI); elsewhere it
//! is taken from PATH.

use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;

use anime_tv_core::torrent::{Engine, EngineOptions, Opened, Status};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(target_os = "linux")]
use crate::x11host;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, OnceCell};

/// Label of the controls window.
pub const OVERLAY: &str = "player-ui";

#[derive(Default)]
pub struct Player {
    engine: OnceCell<Engine>,
    mpv: Mutex<Option<Child>>,
    live: Mutex<Option<Live>>,
}

/// The current mpv session.
struct Live {
    pid: u32,
    /// what the controls show (title, episode, cover…), from the UI
    info: Value,
    /// commands to mpv's IPC
    tx: mpsc::UnboundedSender<String>,
    /// child window mpv draws into (Windows), 0 = own window
    host: isize,
    /// what mpv plays (clips are cut from it)
    url: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineSettings {
    /// where episodes are downloaded; empty = the app's cache folder
    #[serde(default)]
    pub download_dir: Option<String>,
    /// upload limit in KiB/s; None = unlimited, 0 = minimum
    #[serde(default)]
    pub upload_kib: Option<u32>,
    /// download limit in KiB/s; None = unlimited
    #[serde(default)]
    pub download_kib: Option<u32>,
    /// accept incoming peer connections (+ UPnP); applied when the engine
    /// starts (first playback after launching the app)
    #[serde(default)]
    pub incoming: bool,
    #[serde(default)]
    pub upnp: bool,
    /// the user's folder for finished downloads; empty = see `library_dir`
    #[serde(default)]
    pub library_dir: Option<String>,
    /// where clips are saved; empty = Videos/AnyTV/Clips
    #[serde(default)]
    pub clips_dir: Option<String>,
}

fn chosen(d: &Option<String>) -> Option<PathBuf> {
    d.as_deref().map(str::trim).filter(|d| !d.is_empty()).map(PathBuf::from).filter(|p| p.is_absolute())
}

fn videos(app: &AppHandle) -> Result<PathBuf, String> {
    let p = app.path();
    p.video_dir().or_else(|_| p.home_dir()).map(|d| d.join("AnyTV")).map_err(|e| e.to_string())
}

/// The user's folder: the one they chose, else the download folder they
/// had chosen before this setting existed, else Videos/AnyTV.
pub(crate) fn library_dir(app: &AppHandle, s: &EngineSettings) -> Result<PathBuf, String> {
    chosen(&s.library_dir).or_else(|| chosen(&s.download_dir)).map_or_else(|| videos(app), Ok)
}

pub(crate) fn clips_dir(app: &AppHandle, s: &EngineSettings) -> Result<PathBuf, String> {
    chosen(&s.clips_dir).map_or_else(|| videos(app).map(|d| d.join("Clips")), Ok)
}

/// Is this file in the download folder or in the user's folder?
pub(crate) fn inside_folders(app: &AppHandle, file: &std::path::Path, s: &EngineSettings) -> bool {
    let Ok(file) = file.canonicalize() else { return false };
    let dirs = [download_dir(app, s), library_dir(app, s)];
    let inside = dirs.into_iter().flatten().filter_map(|d| d.canonicalize().ok()).any(|d| file.starts_with(d));
    inside && file.is_file()
}

/// Where episodes are downloaded: the user's folder, else the app's cache.
pub(crate) fn download_dir(app: &AppHandle, s: &EngineSettings) -> Result<PathBuf, String> {
    Ok(match s.download_dir.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => PathBuf::from(d),
        None => app.path().app_cache_dir().map_err(|e| e.to_string())?.join("downloads"),
    })
}

pub(crate) async fn engine<'a>(app: &AppHandle, p: &'a Player, s: &EngineSettings) -> Result<&'a Engine, String> {
    p.engine
        .get_or_try_init(|| async {
            let dir = download_dir(app, s)?;
            let o = EngineOptions {
                down_kib: s.download_kib,
                up_kib: s.upload_kib,
                incoming: s.incoming,
                upnp: s.incoming && s.upnp,
                peer_limit: None,
                state_dir: app.path().app_data_dir().ok().map(|d| d.join("engine")),
            };
            Engine::start(dir, o).await.map_err(|e| format!("no se pudo iniciar el motor torrent: {e}"))
        })
        .await
}

/// Opens the first source that works (a .torrent link, then the magnet…)
/// and returns the local URL of the file to play. A link that is a video is
/// returned as `direct`.
#[tauri::command]
pub async fn play_open(
    app: AppHandle,
    player: State<'_, Player>,
    sources: Vec<String>,
    file_idx: Option<usize>,
    season: Option<u32>,
    episode: Option<u32>,
    settings: EngineSettings,
) -> Result<Opened, String> {
    let e = engine(&app, &player, &settings).await?;
    e.open_any(&sources, file_idx, season, episode).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn play_status(player: State<'_, Player>, id: usize, file_idx: usize) -> Result<Status, String> {
    let e = player.engine.get().ok_or("el motor torrent no está iniciado")?;
    e.status(id, file_idx).map_err(|e| e.to_string())
}

impl Player {
    /// The torrent engine, if it was started.
    pub fn engine(&self) -> Option<&Engine> {
        self.engine.get()
    }

    /// What mpv is playing now.
    pub fn playing_url(&self) -> Option<String> {
        self.live.lock().ok()?.as_ref().map(|l| l.url.clone())
    }
}

/// Pauses or resumes a torrent of the download queue.
#[tauri::command]
pub async fn engine_pause(player: State<'_, Player>, id: usize, paused: bool) -> Result<(), String> {
    let e = player.engine.get().ok_or("el motor torrent no está iniciado")?;
    e.set_paused(id, paused).await.map_err(|e| e.to_string())
}

/// Size of a downloaded episode on disk, or None when it is gone (moved,
/// deleted by hand): the downloads list checks its files with this.
#[tauri::command]
pub fn local_file(path: String) -> Option<u64> {
    let m = std::fs::metadata(&path).ok()?;
    m.is_file().then(|| m.len())
}

/// Deletes a downloaded episode that is no longer in the engine. Only files
/// inside the download folder or the user's folder can be deleted this way.
#[tauri::command]
pub fn local_delete(app: AppHandle, path: String, settings: EngineSettings) -> Result<(), String> {
    let file = match PathBuf::from(&path).canonicalize() {
        Ok(f) => f,
        Err(_) => return Ok(()), // already gone
    };
    if !local_video(&path) || !inside_folders(&app, &file, &settings) {
        return Err("solo se pueden borrar episodios de la carpeta de descargas".into());
    }
    std::fs::remove_file(&file).map_err(|e| e.to_string())?;
    // the empty folders it leaves (a pack's, or title / season) go too
    let roots: Vec<_> = [download_dir(&app, &settings), library_dir(&app, &settings)].into_iter().flatten().filter_map(|d| d.canonicalize().ok()).collect();
    for parent in file.ancestors().skip(1).take(2) {
        if roots.iter().any(|r| r == parent) || std::fs::remove_dir(parent).is_err() {
            break;
        }
    }
    Ok(())
}

/// Video files mpv may open from disk (downloaded episodes).
pub(crate) fn local_video(url: &str) -> bool {
    const EXT: &[&str] = &["mkv", "mp4", "avi", "webm", "m4v", "mov", "ts", "wmv", "flv"];
    let p = std::path::Path::new(url);
    p.is_absolute()
        && p.is_file()
        && p.extension().and_then(|e| e.to_str()).is_some_and(|e| EXT.contains(&e.to_ascii_lowercase().as_str()))
}

/// Applies new speed limits to the running engine (no-op before it starts:
/// play_open passes them then).
#[tauri::command]
pub fn engine_limits(player: State<'_, Player>, download_kib: Option<u32>, upload_kib: Option<u32>) {
    if let Some(e) = player.engine.get() {
        e.set_limits(download_kib, upload_kib);
    }
}

/// Whether the engine is running and with which network mode, for Settings
/// ("se aplica al reiniciar").
#[tauri::command]
pub fn engine_started(player: State<'_, Player>) -> bool {
    player.engine.get().is_some()
}

/// Stops a torrent (and deletes its files when asked).
#[tauri::command]
pub async fn play_close(player: State<'_, Player>, clips: State<'_, crate::clips::Clips>, id: usize, delete_files: bool) -> Result<(), String> {
    clips.wait_torrent(id).await;
    match player.engine.get() {
        Some(e) => e.close(id, delete_files).await.map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

pub(crate) fn mpv_path(app: &AppHandle) -> PathBuf {
    if cfg!(windows) {
        if let Ok(dir) = app.path().resource_dir() {
            let p = dir.join("mpv").join("mpv.exe");
            if p.exists() {
                return p;
            }
        }
        // next to the executable (portable build)
        if let Ok(exe) = std::env::current_exe() {
            if let Some(p) = exe.parent().map(|d| d.join("mpv").join("mpv.exe")).filter(|p| p.exists()) {
                return p;
            }
        }
    }
    PathBuf::from("mpv")
}

/// No console window flashing by on Windows.
pub(crate) fn no_console(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

/// Language codes mpv matches against track tags, for our language ids.
fn mpv_langs(ids: &[String]) -> String {
    let mut out: Vec<&str> = Vec::new();
    for id in ids {
        let codes: &[&str] = match id.as_str() {
            "es" => &["spa", "es", "es-ES", "es-419"],
            "es-419" => &["es-419", "es-MX", "spa", "es"],
            "en" => &["eng", "en"],
            "ja" => &["jpn", "ja"],
            "pt-BR" => &["pt-BR", "por", "pt"],
            "fr" => &["fre", "fra", "fr"],
            "de" => &["ger", "deu", "de"],
            "it" => &["ita", "it"],
            _ => &[],
        };
        for c in codes {
            if !out.contains(c) {
                out.push(c);
            }
        }
    }
    out.join(",")
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchArgs {
    pub url: String,
    /// window / media title, e.g. "Frieren · Episodio 5"
    pub title: String,
    /// preferred audio and subtitle languages, most wanted first (our ids)
    #[serde(default)]
    pub audio: Vec<String>,
    #[serde(default)]
    pub subs: Vec<String>,
    /// shown by the controls window (series, episode, cover, has next…)
    #[serde(default)]
    pub info: Value,
    /// start at this second (a note's moment)
    #[serde(default)]
    pub start: Option<f64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Exited {
    code: Option<i32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Launched {
    /// mpv is inside the app window, with the app's controls
    embedded: bool,
}

fn ipc_path() -> String {
    // unique enough to keep two app instances apart
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let tag = format!("{}-{:x}", std::process::id(), t & 0xffff_ffff);
    if cfg!(windows) {
        format!(r"\\.\pipe\anytv-mpv-{tag}")
    } else {
        std::env::temp_dir().join(format!("anytv-mpv-{tag}.sock")).display().to_string()
    }
}

/// Opens mpv on `url` (replacing a previous one): inside the app window on
/// Windows and on Linux with X11, in its own window elsewhere. Emits `player-exited` when mpv
/// goes away, and every mpv event / property change as `mpv`.
#[tauri::command]
pub async fn play_launch(app: AppHandle, player: State<'_, Player>, args: LaunchArgs) -> Result<Launched, String> {
    if !(args.url.starts_with("http://") || args.url.starts_with("https://") || local_video(&args.url)) {
        return Err("URL no válida".into());
    }
    stop_mpv(&app, &player);

    // the child window mpv draws into
    let host = create_host(&app).await.unwrap_or(0);
    let embedded = host != 0;

    let ipc = ipc_path();
    let mut cmd = Command::new(mpv_path(&app));
    cmd.arg(format!("--input-ipc-server={ipc}"))
        .arg(format!("--title={} — AnyTV", args.title))
        .arg(format!("--force-media-title={}", args.title))
        .arg("--cache=yes")
        .arg("--demuxer-readahead-secs=60")
        .arg("--network-timeout=120")
        .arg("--save-position-on-quit=no")
        .arg("--hwdec=auto-safe")
        // snapshots for notes (player_snapshot)
        .arg("--screenshot-format=jpg")
        .arg("--screenshot-jpeg-quality=88")
        .arg("--sub-auto=fuzzy")
        .arg("--volume-max=100");
    if embedded {
        // the app draws the controls: no mpv keys, mouse, OSC or OSD
        cmd.arg(format!("--wid={host}"))
            .arg("--keep-open=yes")
            .arg("--osc=no")
            .arg("--osd-level=0")
            .arg("--input-default-bindings=no")
            .arg("--input-vo-keyboard=no")
            .arg("--input-cursor=no")
            .arg("--cursor-autohide=always");
        // black is the default; mpv before 0.38 (Ubuntu 24.04) stops at this
        // option, and on Linux mpv is the system's
        #[cfg(windows)]
        cmd.arg("--background-color=#000000");
        // the host is an X11 window: mpv must not pick Wayland. An empty or
        // missing name would still find the default socket.
        #[cfg(target_os = "linux")]
        cmd.env("WAYLAND_DISPLAY", "none")
            .env("XDG_SESSION_TYPE", "x11")
            // without OpenGL mpv would end in SDL, which opens its own window
            .arg("--vo=gpu,gpu-next,x11");
    } else {
        cmd.arg("--force-window=immediate").arg("--keep-open=no");
    }
    if let Some(t) = args.start.filter(|t| t.is_finite() && *t > 0.0) {
        cmd.arg(format!("--start={t:.1}"));
    }
    let alang = mpv_langs(&args.audio);
    if !alang.is_empty() {
        cmd.arg(format!("--alang={alang},jpn,ja"));
    }
    let slang = mpv_langs(&args.subs);
    if !slang.is_empty() {
        cmd.arg(format!("--slang={slang}"));
    }
    cmd.arg("--").arg(&args.url);
    no_console(&mut cmd);
    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            destroy_host(&app, host);
            return Err(if e.kind() == std::io::ErrorKind::NotFound {
                if cfg!(target_os = "linux") {
                    "no se encontró el reproductor mpv: instálalo con el gestor de paquetes de tu distribución (paquete «mpv»)"
                } else {
                    "no se encontró el reproductor mpv"
                }
                .to_string()
            } else {
                format!("no se pudo abrir mpv: {e}")
            });
        }
    };
    let pid = child.id();
    let (tx, rx) = mpsc::unbounded_channel();
    *player.mpv.lock().map_err(|e| e.to_string())? = Some(child);
    *player.live.lock().map_err(|e| e.to_string())? = Some(Live { pid, info: args.info.clone(), tx, host, url: args.url.clone() });
    tauri::async_runtime::spawn(run_ipc(app.clone(), ipc, rx));

    if embedded {
        if let Err(e) = open_overlay(&app) {
            eprintln!("player overlay: {e}");
        }
    }
    watch_exit(app.clone(), pid);
    Ok(Launched { embedded })
}

/// Polls mpv; when it exits, tears the embedding down and tells the UI.
fn watch_exit(app: AppHandle, pid: u32) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(400));
        let p = app.state::<Player>();
        let mut slot = match p.mpv.lock() {
            Ok(s) => s,
            Err(_) => return,
        };
        match slot.as_mut() {
            Some(c) if c.id() == pid => {
                if let Ok(Some(status)) = c.try_wait() {
                    *slot = None;
                    drop(slot);
                    teardown(&app, &p, pid);
                    let _ = app.emit("player-exited", Exited { code: status.code() });
                    return;
                }
            }
            // replaced by a newer mpv or stopped: nothing to report
            _ => return,
        }
    });
}

/// Removes the session `pid` (or any, with 0): the controls window, the
/// child window and fullscreen.
fn teardown(app: &AppHandle, p: &Player, pid: u32) {
    let live = match p.live.lock() {
        Ok(mut l) if pid == 0 || l.as_ref().is_some_and(|x| x.pid == pid) => l.take(),
        _ => None,
    };
    let Some(live) = live else { return };
    if live.host != 0 {
        if let Some(w) = app.get_webview_window(OVERLAY) {
            let _ = w.destroy();
        }
        destroy_host(app, live.host);
        if let Some(main) = app.get_webview_window("main") {
            if main.is_fullscreen().unwrap_or(false) {
                let _ = main.set_fullscreen(false);
            }
            let _ = main.set_focus();
        }
    }
}

fn stop_mpv(app: &AppHandle, p: &Player) {
    if let Ok(mut slot) = p.mpv.lock() {
        if let Some(mut c) = slot.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
    teardown(app, p, 0);
}

/// Closes mpv (and the embedded player) if open.
#[tauri::command]
pub fn play_stop(app: AppHandle, player: State<'_, Player>) {
    stop_mpv(&app, &player);
}

/// What the controls window shows: the `info` the UI passed to play_launch.
#[tauri::command]
pub fn player_info(player: State<'_, Player>) -> Value {
    player.live.lock().ok().and_then(|l| l.as_ref().map(|x| x.info.clone())).unwrap_or(Value::Null)
}

/// Properties the controls may set or cycle. Anything else (notably `run`,
/// `load-script`, `loadfile`…) is refused.
const SETTABLE: &[&str] = &["pause", "volume", "mute", "sid", "aid", "sub-delay", "speed", "sub-visibility", "time-pos", "ab-loop-a", "ab-loop-b"];

fn allowed(cmd: &[Value]) -> bool {
    let name = |i: usize| cmd.get(i).and_then(Value::as_str).unwrap_or("");
    match name(0) {
        "set_property" | "cycle" | "add" => SETTABLE.contains(&name(1)),
        "seek" => cmd.get(1).is_some_and(Value::is_number),
        "frame-step" | "frame-back-step" => cmd.len() == 1,
        _ => false,
    }
}

/// A command from the controls to mpv, e.g. ["seek", 10, "relative"].
#[tauri::command]
pub fn player_cmd(player: State<'_, Player>, cmd: Vec<Value>) -> Result<(), String> {
    if !allowed(&cmd) {
        return Err("comando no permitido".into());
    }
    let live = player.live.lock().map_err(|e| e.to_string())?;
    let live = live.as_ref().ok_or("no hay nada reproduciéndose")?;
    live.tx.send(json!({ "command": cmd }).to_string()).map_err(|_| "el reproductor se cerró".to_string())
}

/// Where note snapshots live (app data folder).
fn shots_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("notes-shots");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// Snapshot names are ours: 16 hex digits + ".jpg" (nothing else is read
/// or deleted through these commands).
fn shot_name_ok(name: &str) -> bool {
    name.len() == 20 && name.ends_with(".jpg") && name[..16].bytes().all(|b| b.is_ascii_hexdigit())
}

/// Saves the current frame (with subtitles) for a note; returns its name.
#[tauri::command]
pub async fn player_snapshot(app: AppHandle, player: State<'_, Player>) -> Result<String, String> {
    let mut b = [0u8; 8];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    let name = format!("{}.jpg", b.iter().map(|x| format!("{x:02x}")).collect::<String>());
    let path = shots_dir(&app)?.join(&name);
    {
        let live = player.live.lock().map_err(|e| e.to_string())?;
        let live = live.as_ref().ok_or("no hay nada reproduciéndose")?;
        let cmd = json!({ "command": ["screenshot-to-file", path.to_string_lossy(), "subtitles"] });
        live.tx.send(cmd.to_string()).map_err(|_| "el reproductor se cerró".to_string())?;
    }
    // mpv writes the file a moment later: wait until it is there and complete
    let mut last = 0u64;
    for _ in 0..40 {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        if let Ok(m) = std::fs::metadata(&path) {
            if m.len() > 0 && m.len() == last {
                return Ok(name);
            }
            last = m.len();
        }
    }
    Err("no se pudo guardar la captura".into())
}

/// A note's snapshot as a data URL, for the UI.
#[tauri::command]
pub fn note_image(app: AppHandle, name: String) -> Result<String, String> {
    Ok(format!("data:image/jpeg;base64,{}", base64(&read_shot(&app, &name)?)))
}

pub(crate) fn read_shot(app: &AppHandle, name: &str) -> Result<Vec<u8>, String> {
    if !shot_name_ok(name) {
        return Err("captura no válida".into());
    }
    std::fs::read(shots_dir(app)?.join(name)).map_err(|_| "la captura ya no está".to_string())
}

#[tauri::command]
pub fn note_image_delete(app: AppHandle, name: String) -> Result<(), String> {
    if !shot_name_ok(&name) {
        return Err("captura no válida".into());
    }
    let _ = std::fs::remove_file(shots_dir(&app)?.join(&name));
    Ok(())
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64_and_names() {
        assert_eq!(super::base64(b""), "");
        assert_eq!(super::base64(b"f"), "Zg==");
        assert_eq!(super::base64(b"fo"), "Zm8=");
        assert_eq!(super::base64(b"foo"), "Zm9v");
        assert_eq!(super::base64(b"foobar"), "Zm9vYmFy");
        assert!(super::shot_name_ok("0123456789abcdef.jpg"));
        assert!(!super::shot_name_ok("../../etc/passwd.jpg"));
        assert!(!super::shot_name_ok("0123456789abcdeg.jpg"));
    }
}

/// Toggles fullscreen of the app window (the player follows it). Returns
/// the new state.
#[tauri::command]
pub fn player_fullscreen(app: AppHandle, on: Option<bool>) -> Result<bool, String> {
    let main = app.get_webview_window("main").ok_or("sin ventana")?;
    let now = main.is_fullscreen().map_err(|e| e.to_string())?;
    let want = on.unwrap_or(!now);
    if want != now {
        main.set_fullscreen(want).map_err(|e| e.to_string())?;
    }
    Ok(want)
}

/// Properties forwarded to the UI as they change.
const OBSERVED: &[&str] = &[
    "pause",
    "time-pos",
    "duration",
    "volume",
    "mute",
    "paused-for-cache",
    "cache-buffering-state",
    "demuxer-cache-time",
    "eof-reached",
    "track-list",
    "seeking",
    "sid",
    "aid",
    "sub-delay",
    // the picture's size as shown, for the clip frame
    "dwidth",
    "dheight",
];

#[cfg(windows)]
async fn connect_ipc(path: &str) -> std::io::Result<tokio::net::windows::named_pipe::NamedPipeClient> {
    tokio::net::windows::named_pipe::ClientOptions::new().open(path)
}

#[cfg(unix)]
async fn connect_ipc(path: &str) -> std::io::Result<tokio::net::UnixStream> {
    tokio::net::UnixStream::connect(path).await
}

/// Connects to mpv's IPC (it appears a moment after mpv starts), observes
/// the properties the controls need and forwards events as `mpv`.
async fn run_ipc(app: AppHandle, path: String, mut rx: mpsc::UnboundedReceiver<String>) {
    let mut conn = None;
    for _ in 0..150 {
        match connect_ipc(&path).await {
            Ok(c) => {
                conn = Some(c);
                break;
            }
            Err(_) => tokio::time::sleep(std::time::Duration::from_millis(100)).await,
        }
        if rx.is_closed() {
            return;
        }
    }
    let Some(conn) = conn else {
        eprintln!("mpv ipc: no connection on {path}");
        return;
    };
    pump(app, conn, &mut rx).await;
    #[cfg(unix)]
    let _ = std::fs::remove_file(&path);
}

async fn pump<S: AsyncRead + AsyncWrite>(app: AppHandle, conn: S, rx: &mut mpsc::UnboundedReceiver<String>) {
    let (r, mut w) = tokio::io::split(conn);
    for (i, p) in OBSERVED.iter().enumerate() {
        let line = json!({ "command": ["observe_property", i + 1, p] }).to_string() + "\n";
        if w.write_all(line.as_bytes()).await.is_err() {
            return;
        }
    }
    let mut lines = BufReader::new(r).lines();
    loop {
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(l)) => {
                    if let Ok(v) = serde_json::from_str::<Value>(&l) {
                        if v.get("event").is_some() {
                            let _ = app.emit("mpv", v);
                        }
                    }
                }
                _ => return,
            },
            cmd = rx.recv() => match cmd {
                Some(c) => {
                    if w.write_all((c + "\n").as_bytes()).await.is_err() {
                        return;
                    }
                }
                None => return,
            },
        }
    }
}

// ---- embedding (Windows, Linux) ----------------------------------------------------

/// The controls window: transparent, borderless, owned by the main window
/// (so it stays above it, hides when it is minimised), over its client area.
fn open_overlay(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.destroy();
    }
    let main = app.get_webview_window("main").ok_or("sin ventana")?;
    let w = tauri::WebviewWindowBuilder::new(app, OVERLAY, tauri::WebviewUrl::App("index.html".into()))
        .title("AnyTV")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        // GTK ignores the size we set on a window that is not resizable
        .resizable(cfg!(target_os = "linux"))
        .visible(false)
        .focused(true)
        .parent(&main)
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    // Alt+F4 on the controls closes the player, not just the controls
    let app2 = app.clone();
    w.on_window_event(move |e| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = app2.emit_to("main", "player-action", json!({ "kind": "close" }));
        }
    });
    sync_geometry(app);
    w.show().map_err(|e| e.to_string())?;
    let _ = w.set_focus();
    Ok(())
}

/// Keeps the child window and the controls on the main window's client
/// area; called on every move / resize of the main window.
pub fn sync_geometry(app: &AppHandle) {
    let host = match app.state::<Player>().live.lock() {
        Ok(l) => l.as_ref().map(|x| x.host).unwrap_or(0),
        Err(_) => 0,
    };
    if host == 0 {
        return;
    }
    let Some(main) = app.get_webview_window("main") else { return };
    #[cfg(not(target_os = "linux"))]
    let (Ok(pos), Ok(size)) = (main.inner_position(), main.inner_size()) else { return };
    // GTK's own numbers count the title bar in: ask the X server
    #[cfg(target_os = "linux")]
    let Some((pos, size)) = main_xid(&main).and_then(x11host::area).map(|(x, y, w, h)| (tauri::PhysicalPosition::new(x, y), tauri::PhysicalSize::new(w, h)))
    else {
        return;
    };
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.set_position(pos);
        let _ = w.set_size(size);
    }
    place_host(host, size.width as i32, size.height as i32);
}

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_CHILD,
        WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_DISABLED, WS_VISIBLE,
    };

    const SS_BLACKRECT: u32 = 0x4;

    /// A black child window covering the parent's client area, on top of
    /// the webview. Disabled: it never takes input (the controls do).
    pub fn create(parent: isize, w: i32, h: i32) -> isize {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        unsafe {
            let hwnd = CreateWindowExW(
                0,
                class.as_ptr(),
                std::ptr::null(),
                WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | WS_DISABLED | SS_BLACKRECT,
                0,
                0,
                w,
                h,
                parent as HWND,
                std::ptr::null_mut(),
                GetModuleHandleW(std::ptr::null()),
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return 0;
            }
            SetWindowPos(hwnd, HWND_TOP, 0, 0, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            hwnd as isize
        }
    }

    pub fn place(hwnd: isize, w: i32, h: i32) {
        unsafe {
            SetWindowPos(hwnd as HWND, HWND_TOP, 0, 0, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
    }

    pub fn destroy(hwnd: isize) {
        unsafe {
            DestroyWindow(hwnd as HWND);
        }
    }
}

/// The main window's X11 id; None under Wayland.
#[cfg(target_os = "linux")]
fn main_xid(main: &tauri::WebviewWindow) -> Option<u32> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    match main.window_handle().ok()?.as_raw() {
        RawWindowHandle::Xlib(h) => u32::try_from(h.window).ok(),
        RawWindowHandle::Xcb(h) => Some(h.window.get()),
        _ => None,
    }
}

/// Creates the child window on the UI thread (it must own it).
async fn create_host(app: &AppHandle) -> Result<isize, String> {
    #[cfg(windows)]
    {
        let main = app.get_webview_window("main").ok_or("sin ventana")?;
        let parent = main.hwnd().map_err(|e| e.to_string())?.0 as isize;
        let size = main.inner_size().map_err(|e| e.to_string())?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(win::create(parent, size.width as i32, size.height as i32));
        })
        .map_err(|e| e.to_string())?;
        let h = rx.await.map_err(|e| e.to_string())?;
        if h == 0 {
            return Err("no se pudo crear la ventana del vídeo".into());
        }
        Ok(h)
    }
    #[cfg(target_os = "linux")]
    {
        let main = app.get_webview_window("main").ok_or("sin ventana")?;
        match main_xid(&main).map(x11host::create) {
            Some(h) if h != 0 => Ok(h as isize),
            _ => Err("no se pudo crear la ventana del vídeo".into()),
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = app;
        Err("solo en Windows y Linux".into())
    }
}

fn place_host(host: isize, w: i32, h: i32) {
    #[cfg(windows)]
    win::place(host, w, h);
    #[cfg(target_os = "linux")]
    x11host::place(host as u32, w.max(1) as u32, h.max(1) as u32);
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = (host, w, h);
}

fn destroy_host(app: &AppHandle, host: isize) {
    if host == 0 {
        return;
    }
    #[cfg(windows)]
    {
        let _ = app.run_on_main_thread(move || win::destroy(host));
    }
    #[cfg(target_os = "linux")]
    x11host::destroy(host as u32);
    #[cfg(not(windows))]
    let _ = app;
}

/// On app exit: close mpv.
pub fn shutdown(player: &Player) {
    if let Ok(mut slot) = player.mpv.lock() {
        if let Some(mut c) = slot.take() {
            let _ = c.kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_harmless_commands() {
        let c = |v: Value| allowed(v.as_array().unwrap());
        assert!(c(json!(["set_property", "pause", true])));
        assert!(c(json!(["cycle", "mute"])));
        assert!(c(json!(["seek", 10, "relative"])));
        assert!(c(json!(["add", "volume", -5])));
        assert!(!c(json!(["run", "cmd.exe"])));
        assert!(!c(json!(["set_property", "input-ipc-server", "x"])));
        assert!(!c(json!(["loadfile", "C:/x"])));
        assert!(!c(json!(["seek", "x"])));
    }
}
