//! Files the app leaves in the user's own folders: names every system
//! accepts, finished downloads put in their place, and bundles (a folder or
//! a .zip) of exported notes.

use std::io::Write;
use std::path::{Component, Path, PathBuf};

/// A file or folder name that is valid on Windows, macOS and Linux.
pub fn safe_name(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            ':' => out.push_str(" -"),
            '/' | '\\' | '|' => out.push('-'),
            '<' | '>' | '"' | '?' | '*' => {}
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    let out: String = out.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect();
    // no trailing dots or spaces; device names are reserved on Windows
    let out = out.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    let stem = out.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    match (out.is_empty(), reserved) {
        (true, _) => "_".into(),
        (_, true) => format!("_{out}"),
        _ => out,
    }
}

/// `dir/stem.ext`, or "stem (2).ext"… when it is taken.
pub fn free_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let name = |n: u32| {
        let s = if n == 1 { stem.to_string() } else { format!("{stem} ({n})") };
        dir.join(if ext.is_empty() { s } else { format!("{s}.{ext}") })
    };
    (1..).map(name).find(|p| !p.exists()).expect("a free name")
}

/// Moves a finished download to `root/<folders…>/<stem>.<its extension>` and
/// returns where it is now. Works across drives (copy, then delete).
pub fn place(src: &Path, root: &Path, folders: &[String], stem: &str) -> std::io::Result<PathBuf> {
    let mut dir = root.to_path_buf();
    dir.extend(folders.iter().map(|f| safe_name(f)));
    let ext = src.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let stem = safe_name(stem);
    // already there (the same folder is used for everything)
    if src.parent() == Some(dir.as_path()) && src.file_stem().is_some_and(|s| s.to_string_lossy() == stem) {
        return Ok(src.to_path_buf());
    }
    std::fs::create_dir_all(&dir)?;
    let dest = free_path(&dir, &stem, &ext);
    if std::fs::rename(src, &dest).is_err() {
        let part = dest.with_extension(format!("{ext}.part"));
        let copied = std::fs::copy(src, &part).and_then(|_| std::fs::rename(&part, &dest));
        if let Err(e) = copied {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        // still open somewhere: undo, so it can be tried again
        std::fs::remove_file(src).inspect_err(|_| {
            let _ = std::fs::remove_file(&dest);
        })?;
    }
    // the folder a pack left empty
    if let Some(p) = src.parent() {
        let _ = std::fs::remove_dir(p);
    }
    Ok(dest)
}

/// One file of a bundle: a relative path with "/" and its bytes.
pub struct Entry {
    pub path: String,
    pub data: Vec<u8>,
}

/// Only plain relative paths ("img/a.jpg"): nothing leaves the bundle.
fn relative(p: &str) -> std::io::Result<PathBuf> {
    let path = PathBuf::from(p);
    let ok = !p.is_empty() && !p.contains(['\\', ':']) && path.components().all(|c| matches!(c, Component::Normal(_)));
    ok.then_some(path).ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "ruta no válida"))
}

/// Writes the entries inside the folder `dir` (created if needed).
pub fn write_folder(dir: &Path, entries: &[Entry]) -> std::io::Result<()> {
    let paths = entries.iter().map(|e| relative(&e.path)).collect::<Result<Vec<_>, _>>()?;
    std::fs::create_dir_all(dir)?;
    for (e, p) in entries.iter().zip(paths) {
        let to = dir.join(p);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(to, &e.data)?;
    }
    Ok(())
}

/// Writes the entries to a .zip, inside a folder named `top`.
pub fn write_zip(file: &Path, top: &str, entries: &[Entry]) -> std::io::Result<()> {
    for e in entries {
        relative(&e.path)?;
    }
    let part = file.with_extension("zip.part");
    let write = || -> std::io::Result<()> {
        let mut z = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&part)?));
        for e in entries {
            // pictures are compressed already
            let packed = e.path.ends_with(".jpg") || e.path.ends_with(".png") || e.path.ends_with(".webp");
            let method = if packed { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated };
            z.start_file(format!("{top}/{}", e.path), zip::write::SimpleFileOptions::default().compression_method(method))?;
            z.write_all(&e.data)?;
        }
        z.finish()?.flush()?;
        std::fs::rename(&part, file)
    };
    write().inspect_err(|_| {
        let _ = std::fs::remove_file(&part);
    })
}

/// Downloads a picture (a cover) for a bundle: https only, at most 8 MB.
/// Returns its extension and bytes.
pub async fn fetch_image(url: &str) -> anyhow::Result<(&'static str, Vec<u8>)> {
    anyhow::ensure!(url.starts_with("https://"), "URL no válida");
    let http = reqwest::Client::builder().timeout(std::time::Duration::from_secs(12)).build()?;
    let mut r = http.get(url).send().await?.error_for_status()?;
    let mut data = Vec::new();
    while let Some(c) = r.chunk().await? {
        data.extend_from_slice(&c);
        anyhow::ensure!(data.len() <= 8 << 20, "imagen demasiado grande");
    }
    Ok((image_ext(&data).ok_or_else(|| anyhow::anyhow!("no es una imagen"))?, data))
}

/// Several at once; None where one could not be fetched.
pub async fn fetch_images(urls: Vec<String>) -> Vec<Option<(&'static str, Vec<u8>)>> {
    futures::future::join_all(urls.iter().map(|u| async { fetch_image(u).await.ok() })).await
}

fn image_ext(b: &[u8]) -> Option<&'static str> {
    match b {
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let mut b = [0u8; 6];
        getrandom::fill(&mut b).unwrap();
        let d = std::env::temp_dir().join(format!("atv-{tag}-{}", b.map(|x| format!("{x:02x}")).concat()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn names() {
        assert_eq!(safe_name("Re:Zero / S2?"), "Re -Zero - S2");
        assert_eq!(safe_name("  Dr. Stone.  "), "Dr. Stone");
        assert_eq!(safe_name("con"), "_con");
        assert_eq!(safe_name("COM1.mkv"), "_COM1.mkv");
        assert_eq!(safe_name("???"), "_");
        assert_eq!(safe_name(".."), "_");
        assert_eq!(safe_name("葬送のフリーレン"), "葬送のフリーレン");
        assert!(safe_name(&"ñ".repeat(400)).chars().count() <= 120);
    }

    #[test]
    fn placing_a_download() {
        let d = tmp("place");
        let pack = d.join("cache/[Group] Pack");
        std::fs::create_dir_all(&pack).unwrap();
        let put = |n: &str| {
            std::fs::create_dir_all(&pack).unwrap();
            std::fs::write(pack.join(n), n).unwrap();
            pack.join(n)
        };
        let root = d.join("lib");
        let folders = ["Show: X".to_string(), "Temporada 01".to_string()];
        let a = place(&put("a.MKV"), &root, &folders, "Show: X - S01E01").unwrap();
        assert_eq!(a, root.join("Show - X/Temporada 01/Show - X - S01E01.mkv"));
        assert!(a.is_file() && !pack.exists());
        // a second one with the same name does not overwrite it
        let b = place(&put("b.mkv"), &root, &folders, "Show: X - S01E01").unwrap();
        assert!(b.ends_with("Show - X - S01E01 (2).mkv"));
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "a.MKV");
        // already in place: left alone
        assert_eq!(place(&a, &root, &folders, "Show: X - S01E01").unwrap(), a);
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn bundles() {
        let d = tmp("bundle");
        let e = |p: &str| Entry { path: p.into(), data: b"hola".to_vec() };
        write_folder(&d.join("site"), &[e("index.html"), e("img/a.jpg")]).unwrap();
        assert!(d.join("site/img/a.jpg").is_file());
        for bad in ["../x", "/etc/x", "a/../../x", "C:/x", "a\\b", ""] {
            assert!(write_folder(&d, &[e(bad)]).is_err(), "{bad}");
            assert!(write_zip(&d.join("n.zip"), "n", &[e(bad)]).is_err(), "{bad}");
        }
        let z = d.join("n.zip");
        write_zip(&z, "Notas", &[e("índice.md"), e("img/a.jpg")]).unwrap();
        let mut r = zip::ZipArchive::new(std::fs::File::open(&z).unwrap()).unwrap();
        assert_eq!(r.len(), 2);
        let mut s = String::new();
        std::io::Read::read_to_string(&mut r.by_name("Notas/índice.md").unwrap(), &mut s).unwrap();
        assert_eq!(s, "hola");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn image_kinds() {
        assert_eq!(image_ext(&[0xff, 0xd8, 0xff, 0xe0]), Some("jpg"));
        assert_eq!(image_ext(b"RIFF\0\0\0\0WEBPVP8 "), Some("webp"));
        assert_eq!(image_ext(b"<html>"), None);
    }
}
