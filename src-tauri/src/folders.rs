//! The user's folders: where finished downloads and clips go, opening them,
//! and exporting the notes.

use std::path::PathBuf;
use std::sync::Mutex;

use anime_tv_core::files::{self, Entry};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::player::{self, EngineSettings};

/// The last exported notes: the only path `export_open` opens.
#[derive(Default)]
pub struct Exported(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folders {
    library: String,
    clips: String,
    downloads: String,
    documents: String,
}

/// The folders in use, with the defaults filled in.
#[tauri::command]
pub fn folders(app: AppHandle, settings: EngineSettings) -> Result<Folders, String> {
    let s = |p: PathBuf| p.to_string_lossy().into_owned();
    Ok(Folders {
        library: s(player::library_dir(&app, &settings)?),
        clips: s(player::clips_dir(&app, &settings)?),
        downloads: s(player::download_dir(&app, &settings)?),
        documents: app.path().document_dir().map(s).unwrap_or_default(),
    })
}

/// Opens one of them in the file explorer ("library" or "clips").
#[tauri::command]
pub fn folder_open(app: AppHandle, which: String, settings: EngineSettings) -> Result<(), String> {
    let dir = match which.as_str() {
        "library" => player::library_dir(&app, &settings)?,
        "clips" => player::clips_dir(&app, &settings)?,
        _ => return Err("carpeta no válida".into()),
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Puts a finished download in the user's folder with a readable name;
/// returns its new path.
#[tauri::command]
pub async fn library_place(app: AppHandle, path: String, folders: Vec<String>, stem: String, settings: EngineSettings) -> Result<String, String> {
    let root = player::library_dir(&app, &settings)?;
    let src = PathBuf::from(&path);
    if !player::local_video(&path) || !player::inside_folders(&app, &src, &settings) {
        return Err("solo se pueden mover episodios de la carpeta de descargas".into());
    }
    // another drive means copying gigabytes: not on an async thread
    tauri::async_runtime::spawn_blocking(move || files::place(&src, &root, &folders, &stem))
        .await
        .map_err(|e| e.to_string())?
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| format!("no se pudo mover a tu carpeta: {e}"))
}

#[derive(Deserialize)]
pub struct TextFile {
    path: String,
    text: String,
}
#[derive(Deserialize)]
pub struct Shot {
    /// a note's snapshot
    name: String,
    path: String,
}
#[derive(Deserialize)]
pub struct Cover {
    /// what the texts have where the picture's path goes
    token: String,
    url: String,
    /// path without the extension, as the texts link to it
    path: String,
    /// folders of the bundle that need it ("" = the top one)
    roots: Vec<String>,
}

#[derive(Serialize)]
pub struct Export {
    path: String,
    /// snapshots that are no longer on this computer
    missing: usize,
}

/// Writes the exported notes (texts made by the UI, plus snapshots and
/// covers) as a new folder inside `dest`, or as the .zip file `dest`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn notes_export(
    app: AppHandle,
    last: State<'_, Exported>,
    texts: Vec<TextFile>,
    shots: Vec<Shot>,
    covers: Vec<Cover>,
    name: String,
    dest: String,
    zip: bool,
) -> Result<Export, String> {
    let dest = PathBuf::from(dest);
    if !dest.is_absolute() {
        return Err("carpeta no válida".into());
    }
    let mut entries = Vec::new();
    let mut texts = texts;
    let pictures = files::fetch_images(covers.iter().map(|c| c.url.clone()).collect()).await;
    for (c, p) in covers.iter().zip(pictures) {
        // without connection the notes go without covers
        let path = match p {
            Some((ext, data)) => {
                let path = format!("{}.{ext}", c.path);
                for r in &c.roots {
                    let to = if r.is_empty() { path.clone() } else { format!("{r}/{path}") };
                    entries.push(Entry { path: to, data: data.clone() });
                }
                path
            }
            None => String::new(),
        };
        for t in &mut texts {
            t.text = t.text.replace(&c.token, &path);
        }
    }
    let mut missing = 0;
    for s in shots {
        match player::read_shot(&app, &s.name) {
            Ok(data) => entries.push(Entry { path: s.path, data }),
            Err(_) => missing += 1,
        }
    }
    entries.extend(texts.into_iter().map(|t| Entry { path: t.path, data: t.text.into_bytes() }));
    let name = files::safe_name(&name);
    let out = tauri::async_runtime::spawn_blocking(move || {
        if zip {
            let file = if dest.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) { dest } else { dest.with_extension("zip") };
            files::write_zip(&file, &name, &entries).map(|_| file)
        } else {
            let dir = files::free_path(&dest, &name, "");
            files::write_folder(&dir, &entries).map(|_| dir)
        }
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("no se pudieron guardar las notas: {e}"))?;
    let path = out.to_string_lossy().into_owned();
    *last.0.lock().map_err(|e| e.to_string())? = Some(out);
    Ok(Export { path, missing })
}

/// Opens what was just exported: the site in the browser, else the folder
/// or the .zip.
#[tauri::command]
pub fn export_open(app: AppHandle, last: State<'_, Exported>) -> Result<(), String> {
    let p = last.0.lock().map_err(|e| e.to_string())?.clone().ok_or("no hay nada exportado")?;
    let index = p.join("index.html");
    let p = if index.is_file() { index } else { p };
    app.opener().open_path(p.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}
