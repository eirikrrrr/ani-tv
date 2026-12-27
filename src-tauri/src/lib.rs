//! Tauri shell: the window plus the commands the UI calls. Discord IPC calls
//! block on a socket/pipe, so the commands run off the main thread (`async`).

use std::sync::Mutex;

mod cast;
mod clips;
mod config;
mod folders;
mod player;
mod room;
#[cfg(target_os = "linux")]
mod x11host;

use anime_tv_core::discord::{Discord, Idle, Presence};
use anime_tv_core::rank::{rank, Prefs, Ranked, Wanted};
use anime_tv_core::addons::{self, CatalogEntry, Manifest, StreamSupport};
use anime_tv_core::sources::{search_all, Kind, search_source, Source, SourceError, SourceKind};
use serde::Serialize;
use tauri::{Manager, RunEvent, State};

#[derive(Default)]
struct AppState {
    discord: Mutex<Option<Discord>>,
}

#[tauri::command(async)]
fn discord_connect(state: State<'_, AppState>, client_id: String) -> Result<(), String> {
    let mut slot = state.discord.lock().map_err(|e| e.to_string())?;
    if let Some(d) = slot.as_mut() {
        if d.client_id() == client_id && d.is_connected() {
            return Ok(());
        }
        d.disconnect();
    }
    let mut d = Discord::new(client_id);
    d.connect().map_err(|e| e.to_string())?;
    *slot = Some(d);
    Ok(())
}

#[tauri::command(async)]
fn discord_set(state: State<'_, AppState>, presence: Presence) -> Result<(), String> {
    let mut slot = state.discord.lock().map_err(|e| e.to_string())?;
    match slot.as_mut() {
        Some(d) => d.set(&presence).map_err(|e| e.to_string()),
        None => Err("Discord no está conectado".into()),
    }
}

#[tauri::command(async)]
fn discord_idle(state: State<'_, AppState>, idle: Idle) -> Result<(), String> {
    let mut slot = state.discord.lock().map_err(|e| e.to_string())?;
    match slot.as_mut() {
        Some(d) => d.set_idle(&idle).map_err(|e| e.to_string()),
        None => Err("Discord no está conectado".into()),
    }
}

#[tauri::command(async)]
fn discord_clear(state: State<'_, AppState>) -> Result<(), String> {
    let mut slot = state.discord.lock().map_err(|e| e.to_string())?;
    match slot.as_mut() {
        Some(d) => d.clear().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[tauri::command(async)]
fn discord_disconnect(state: State<'_, AppState>) {
    if let Ok(mut slot) = state.discord.lock() {
        if let Some(mut d) = slot.take() {
            d.disconnect();
        }
    }
}

#[derive(Serialize)]
struct SearchResult {
    results: Vec<Ranked>,
    errors: Vec<SourceError>,
    /// releases the sources returned before filtering by series/episode
    total: usize,
}

/// Searches every enabled source for an episode and returns the matching
/// releases, best first by the user's preferences.
#[tauri::command]
async fn sources_search(sources: Vec<Source>, wanted: Wanted, prefs: Prefs) -> Result<SearchResult, String> {
    let out = search_all(&sources, &wanted.queries(), wanted.kind(), wanted.addon_target()).await;
    let total = out.releases.len();
    Ok(SearchResult { results: rank(out.releases, &wanted, &prefs), errors: out.errors, total })
}

/// "Probar" in Settings: feeds fetch their latest items, addons their
/// manifest. Returns a short status line.
#[tauri::command]
async fn source_test(source: Source) -> Result<String, String> {
    match &source.kind {
        SourceKind::Stremio { url, .. } => {
            let (_, m) = addons::fetch_manifest(url).await.map_err(|e| e.to_string())?;
            Ok(format!("Funciona: {} {}", m.name, m.version))
        }
        _ => search_source(&source, "", Kind::Series)
            .await
            .map(|r| format!("Funciona: {} resultados recientes", r.len()))
            .map_err(|e| e.to_string()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AddonInfo {
    /// base URL to install
    url: String,
    manifest: Manifest,
    /// None = the addon offers no streams
    streams: Option<StreamSupport>,
}

/// Reads an addon's manifest for the install dialog (URL, stremio:// link).
#[tauri::command]
async fn addon_manifest(url: String) -> Result<AddonInfo, String> {
    let (url, manifest) = addons::fetch_manifest(&url).await.map_err(|e| e.to_string())?;
    let streams = manifest.stream_support();
    Ok(AddonInfo { url, manifest, streams })
}

/// The addon store: one catalogue (Stremio's addonscollection.json format).
#[tauri::command]
async fn addon_catalog(url: String) -> Result<Vec<CatalogEntry>, String> {
    addons::fetch_catalog(&url).await.map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // GNOME on Wayland: run through XWayland, which mpv also needs to draw
    // inside a window. The user's own GDK_BACKEND wins.
    #[cfg(target_os = "linux")]
    if std::env::var_os("GDK_BACKEND").is_none() && std::env::var_os("DISPLAY").is_some() {
        std::env::set_var("GDK_BACKEND", "x11");
        // under X11 the window stays black on some graphics (VMware)
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(player::Player::default())
        .manage(room::Rooms::default())
        .manage(clips::Clips::default())
        .manage(folders::Exported::default())
        .invoke_handler(tauri::generate_handler![
            discord_connect,
            discord_set,
            discord_idle,
            discord_clear,
            discord_disconnect,
            sources_search,
            source_test,
            addon_manifest,
            addon_catalog,
            player::play_open,
            player::play_status,
            player::play_close,
            player::engine_limits,
            player::engine_pause,
            player::player_snapshot,
            player::note_image,
            player::note_image_delete,
            player::local_file,
            player::local_delete,
            clips::clip_make,
            clips::clip_join,
            clips::clip_cancel,
            clips::clip_files,
            clips::clip_delete,
            clips::clip_rename,
            config::config_path,
            config::config_read,
            config::config_write,
            config::config_open,
            folders::folders,
            folders::folder_open,
            folders::library_place,
            folders::notes_export,
            folders::export_open,
            cast::cast_discover,
            cast::cast_play,
            cast::cast_cmd,
            cast::cast_status,
            cast::cast_stop,
            room::room_create,
            room::room_join,
            room::room_send,
            room::room_leave,
            player::engine_started,
            player::play_launch,
            player::play_stop,
            player::player_info,
            player::player_cmd,
            player::player_fullscreen
        ])
        .setup(|app| {
            // the embedded player follows the main window
            if let Some(main) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                main.on_window_event(move |e| {
                    if matches!(
                        e,
                        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. }
                    ) {
                        player::sync_geometry(&handle);
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the app")
        .run(|app, event| {
            // leave no stale "Watching …" in Discord when the app closes
            if let RunEvent::Exit = event {
                player::shutdown(&app.state::<player::Player>());
                app.state::<clips::Clips>().shutdown();
                if let Ok(mut slot) = app.state::<AppState>().discord.lock() {
                    if let Some(mut d) = slot.take() {
                        d.disconnect();
                    }
                }
            }
        });
}
