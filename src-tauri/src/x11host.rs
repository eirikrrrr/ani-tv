//! Linux (X11 or XWayland): the black child window mpv draws into, inside
//! the app's window. Same job as the `win` module in player.rs. The host is
//! made on our own X connection, so it goes away with the app.

use std::sync::OnceLock;

use x11rb::connection::Connection;
use x11rb::protocol::xproto::{ConfigureWindowAux, ConnectionExt, CreateWindowAux, StackMode, WindowClass};
use x11rb::rust_connection::RustConnection;

fn conn() -> Option<&'static RustConnection> {
    static CONN: OnceLock<Option<RustConnection>> = OnceLock::new();
    CONN.get_or_init(|| x11rb::connect(None).ok().map(|(c, _)| c)).as_ref()
}

/// Where the window's client area is on the screen: x, y, width, height.
pub fn area(window: u32) -> Option<(i32, i32, u32, u32)> {
    let c = conn()?;
    let g = c.get_geometry(window).ok()?.reply().ok()?;
    let p = c.translate_coordinates(window, g.root, 0, 0).ok()?.reply().ok()?;
    Some((p.dst_x.into(), p.dst_y.into(), g.width.into(), g.height.into()))
}

/// A black window covering the parent's client area; 0 = not possible.
pub fn create(parent: u32) -> u32 {
    let make = || -> Option<u32> {
        let c = conn()?;
        let g = c.get_geometry(parent).ok()?.reply().ok()?;
        let id = c.generate_id().ok()?;
        // opaque black, also if the parent has an alpha channel
        let black = if g.depth == 32 { 0xff00_0000 } else { 0 };
        let aux = CreateWindowAux::new().background_pixel(black);
        // depth 0 and visual 0: the parent's
        c.create_window(0, id, parent, 0, 0, g.width.max(1), g.height.max(1), 0, WindowClass::INPUT_OUTPUT, 0, &aux).ok()?.check().ok()?;
        c.map_window(id).ok()?.check().ok()?;
        Some(id)
    };
    make().unwrap_or(0)
}

pub fn place(host: u32, w: u32, h: u32) {
    if let Some(c) = conn() {
        let aux = ConfigureWindowAux::new().x(0).y(0).width(w.max(1)).height(h.max(1)).stack_mode(StackMode::ABOVE);
        let _ = c.configure_window(host, &aux);
        let _ = c.flush();
    }
}

pub fn destroy(host: u32) {
    if let Some(c) = conn() {
        let _ = c.destroy_window(host);
        let _ = c.flush();
    }
}
