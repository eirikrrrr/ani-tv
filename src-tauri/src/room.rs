//! Watch-together rooms on the local network: Tauri commands over
//! anime_tv_core::room. The host's app runs the relay and joins it like any
//! other member; what the messages mean is decided in the UI (src/rooms.ts).
//! Messages from the room arrive as `room-msg` events (one JSON string
//! each); `room-closed` tells that the connection ended.

use std::sync::Mutex;
use std::time::Duration;

use anime_tv_core::room::{self, RoomClient, RoomHost};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
pub struct Rooms {
    host: Mutex<Option<RoomHost>>,
    client: Mutex<Option<RoomClient>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Joined {
    pub code: String,
    /// where others can reach the room by hand ("192.168.1.20:51234"),
    /// only for the host
    pub address: Option<String>,
    pub host_name: Option<String>,
}

fn connect_events(app: &AppHandle) -> (impl Fn(String) + Send + Sync + 'static, impl FnOnce() + Send + 'static) {
    let a = app.clone();
    let b = app.clone();
    (move |m: String| {
        let _ = a.emit("room-msg", m);
    }, move || {
        let _ = b.emit("room-closed", ());
    })
}

fn leave_all(rooms: &Rooms) {
    if let Ok(mut c) = rooms.client.lock() {
        c.take();
    }
    if let Ok(mut h) = rooms.host.lock() {
        h.take();
    }
}

/// Opens a room hosted by this app and joins it.
#[tauri::command]
pub async fn room_create(app: AppHandle, rooms: State<'_, Rooms>, name: String) -> Result<Joined, String> {
    leave_all(&rooms);
    let code = room::new_code();
    let host = RoomHost::start(code.clone(), name).await.map_err(|e| format!("no se pudo abrir la sala: {e}"))?;
    let port = host.port;
    let (on_msg, on_close) = connect_events(&app);
    let client = RoomClient::connect(&format!("127.0.0.1:{port}"), &code, on_msg, on_close)
        .await
        .map_err(|e| e.to_string())?;
    let address = anime_tv_core::dlna::local_ip_toward("1.1.1.1").ok().map(|ip| format!("{ip}:{port}"));
    *rooms.host.lock().map_err(|e| e.to_string())? = Some(host);
    *rooms.client.lock().map_err(|e| e.to_string())? = Some(client);
    Ok(Joined { code, address, host_name: None })
}

/// Joins a room on the local network by its code (found with a broadcast)
/// or at an address typed by hand.
#[tauri::command]
pub async fn room_join(app: AppHandle, rooms: State<'_, Rooms>, code: String, address: Option<String>) -> Result<Joined, String> {
    let code = room::normalize_code(&code).ok_or("el código tiene 6 letras o números")?;
    leave_all(&rooms);
    let (addr, host_name) = match address.map(|a| a.trim().to_string()).filter(|a| !a.is_empty()) {
        Some(a) => (a, None),
        None => match room::find(&code, Duration::from_secs(4)).await.map_err(|e| e.to_string())? {
            Some(f) => (f.addr, Some(f.name)),
            None => return Err("no se encontró la sala en tu red local".into()),
        },
    };
    let (on_msg, on_close) = connect_events(&app);
    let client = RoomClient::connect(&addr, &code, on_msg, on_close).await.map_err(|e| e.to_string())?;
    *rooms.client.lock().map_err(|e| e.to_string())? = Some(client);
    Ok(Joined { code, address: None, host_name })
}

#[tauri::command]
pub fn room_send(rooms: State<'_, Rooms>, text: String) -> Result<(), String> {
    let c = rooms.client.lock().map_err(|e| e.to_string())?;
    c.as_ref().ok_or("no estás en ninguna sala")?.send(text).map_err(|e| e.to_string())
}

/// Leaves the room; when this app hosts it, the room closes for everybody.
#[tauri::command]
pub fn room_leave(rooms: State<'_, Rooms>) {
    leave_all(&rooms);
}
