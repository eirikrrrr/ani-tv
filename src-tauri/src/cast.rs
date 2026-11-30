//! Send to TV (DLNA): Tauri commands over anime_tv_core::dlna. The TV
//! fetches the video from the engine's LAN listener, which only runs while
//! casting (`cast_stop` closes it).

use std::time::Duration;

use anime_tv_core::dlna::{self, CastStatus, Renderer};
use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::player::{engine, EngineSettings, Player};

#[tauri::command]
pub async fn cast_discover() -> Result<Vec<Renderer>, String> {
    dlna::discover(Duration::from_secs(3)).await.map_err(|e| format!("no se pudo buscar TVs en la red: {e}"))
}

/// Plays `source` (the player's local URL, a downloaded file or a direct
/// link) on the TV.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cast_play(
    app: AppHandle,
    player: State<'_, Player>,
    renderer: Renderer,
    source: String,
    title: String,
    file_name: String,
    size: Option<u64>,
    start: Option<f64>,
    settings: EngineSettings,
) -> Result<(), String> {
    let e = engine(&app, &player, &settings).await?;
    let url = e.lan_url(&source, &renderer.ip).await.map_err(|e| e.to_string())?;
    dlna::play(&renderer, &url, &title, &file_name, size, start).await.map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CastCmd {
    Pause,
    Resume,
    Seek { to: f64 },
    Volume { value: u32 },
}

#[tauri::command]
pub async fn cast_cmd(renderer: Renderer, cmd: CastCmd) -> Result<(), String> {
    let r = match cmd {
        CastCmd::Pause => dlna::pause(&renderer).await,
        CastCmd::Resume => dlna::resume(&renderer).await,
        CastCmd::Seek { to } => dlna::seek(&renderer, to).await,
        CastCmd::Volume { value } => dlna::set_volume(&renderer, value).await,
    };
    r.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cast_status(renderer: Renderer) -> Result<CastStatus, String> {
    dlna::status(&renderer).await.map_err(|e| e.to_string())
}

/// Stops the TV (if given) and closes the LAN listener.
#[tauri::command]
pub async fn cast_stop(player: State<'_, Player>, renderer: Option<Renderer>) -> Result<(), String> {
    if let Some(r) = renderer {
        let _ = dlna::stop(&r).await;
    }
    if let Some(e) = player.engine() {
        e.stop_lan().await;
    }
    Ok(())
}
