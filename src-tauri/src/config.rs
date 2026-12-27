//! The user's settings as a file they can open, copy and edit:
//! `settings.json` in the app's config folder. The UI decides what goes in
//! it (src/config.ts); here it is only read, written and shown.

use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

/// Far more than any real settings file.
const MAX: u64 = 4 << 20;

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("no se pudo guardar la configuración: {e}"))?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn config_path(app: AppHandle) -> Result<String, String> {
    Ok(file(&app)?.to_string_lossy().into_owned())
}

/// The file's text; None = there is none yet.
#[tauri::command]
pub fn config_read(app: AppHandle) -> Result<Option<String>, String> {
    let p = file(&app)?;
    match std::fs::metadata(&p) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("no se pudo leer la configuración: {e}")),
        Ok(m) if m.len() > MAX => return Err("el archivo de configuración es demasiado grande".into()),
        Ok(_) => {}
    }
    let text = std::fs::read(&p).map_err(|e| format!("no se pudo leer la configuración: {e}"))?;
    // some editors on Windows add a byte order mark
    Ok(Some(String::from_utf8_lossy(&text).trim_start_matches('\u{feff}').to_string()))
}

/// Replaces the file in one step: never a half-written one.
#[tauri::command]
pub fn config_write(app: AppHandle, text: String) -> Result<(), String> {
    let p = file(&app)?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, text)
        .and_then(|_| std::fs::rename(&tmp, &p))
        .map_err(|e| format!("no se pudo guardar la configuración: {e}"))
}

/// Opens the file in a text editor.
#[tauri::command]
pub fn config_open(app: AppHandle) -> Result<(), String> {
    let p = file(&app)?;
    // on Linux .json often belongs to the browser: use the text editor
    if cfg!(target_os = "linux") && open_in_editor(&p) {
        return Ok(());
    }
    // on Windows .json often has no program assigned: Notepad always works
    let with = cfg!(windows).then_some("notepad.exe");
    app.opener().open_path(p.to_string_lossy(), with).map_err(|e| e.to_string())
}

/// Opens it with the desktop's program for plain text; false = there is none.
fn open_in_editor(p: &std::path::Path) -> bool {
    use std::process::Command;
    let Ok(out) = Command::new("xdg-mime").args(["query", "default", "text/plain"]).output() else { return false };
    let editor = String::from_utf8_lossy(&out.stdout).trim().to_string();
    !editor.is_empty() && Command::new("gtk-launch").arg(editor).arg(p).status().is_ok_and(|s| s.success())
}
