//! The Mitos backend: files only. The simulation runs in the page (the engine in crates/core,
//! built to WebAssembly from phase 2), so nothing here is on the hot path.
//!
//! A project is a folder; every command takes the project `root` and a path `rel` inside it,
//! and `resolve` refuses any path that leads outside.

use std::fs;
use std::path::{Component, Path, PathBuf};
use walkdir::WalkDir;

/// The file extension of a circuit file.
const CIRCUIT_EXT: &str = "mitos";
const SKIP_DIRS: &[&str] = &["node_modules", "target", "build", "dist"];

/// A new project's first circuit: one empty sheet called "main".
const EMPTY_CIRCUIT: &str = "{\n  \"circuits\": {\n    \"main\": {\n      \"parts\": [],\n      \"wires\": []\n    }\n  },\n  \"format\": \"mitos/1\"\n}\n";

/// An error the user can act on, as JSON for the page: what went wrong and what to do about it.
/// The page reads it with `describeError` (core.ts).
fn user_error(code: &str, message: impl Into<String>, hint: impl Into<String>) -> String {
    serde_json::json!({ "code": code, "message": message.into(), "hint": hint.into() }).to_string()
}

fn resolve(root: &str, rel: &str) -> Result<PathBuf, String> {
    let root = Path::new(root)
        .canonicalize()
        .map_err(|_| user_error("no-project", "The project folder is gone.", "It may have been moved or renamed. Open it again from its new place."))?;
    let rel_path = Path::new(rel);
    if rel.is_empty()
        || rel_path.is_absolute()
        || rel_path.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)))
    {
        return Err(format!("path outside project: {rel}"));
    }
    let full = root.join(rel_path);
    // An existing file must not lead outside the root through a symlink either.
    if let Ok(real) = full.canonicalize() {
        if !real.starts_with(&root) {
            return Err(format!("path outside project: {rel}"));
        }
    }
    Ok(full)
}

/// Writes to a temporary file beside the target, then renames it over: a crash or a full disk
/// mid-save never leaves a half-written circuit.
fn write_atomic(path: &Path, contents: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = path.with_file_name(format!(".{name}.saving"));
    fs::write(&tmp, contents)?;
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// The project's circuit files, relative to its root: root files first, then by folder.
#[tauri::command]
fn list_circuits(root: String) -> Result<Vec<String>, String> {
    let base = Path::new(&root)
        .canonicalize()
        .map_err(|_| user_error("no-project", "The project folder is gone.", "Open it again from its new place."))?;
    let mut out: Vec<String> = WalkDir::new(&base)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0 || !(name.starts_with('.') || SKIP_DIRS.contains(&name.as_ref()))
        })
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x == CIRCUIT_EXT))
        .filter_map(|e| e.path().strip_prefix(&base).ok().map(|p| p.to_string_lossy().replace('\\', "/")))
        .collect();
    out.sort_by(|a, b| (a.contains('/'), a).cmp(&(b.contains('/'), b)));
    Ok(out)
}

#[tauri::command]
fn read_text(root: String, rel: String) -> Result<String, String> {
    let path = resolve(&root, &rel)?;
    fs::read_to_string(&path).map_err(|e| user_error("read", format!("Couldn't read {rel}."), e.to_string()))
}

#[tauri::command]
fn write_text(root: String, rel: String, contents: String) -> Result<(), String> {
    let path = resolve(&root, &rel)?;
    write_atomic(&path, &contents).map_err(|e| user_error("write", format!("Couldn't save {rel}."), e.to_string()))
}

/// Makes `root` a Mitos project if it isn't one: a folder without circuits gets `main.mitos`.
/// Returns the circuit to open first.
#[tauri::command]
fn init_project(root: String) -> Result<String, String> {
    let existing = list_circuits(root.clone())?;
    if let Some(first) = existing.into_iter().next() {
        return Ok(first);
    }
    let rel = format!("main.{CIRCUIT_EXT}");
    write_text(root, rel.clone(), EMPTY_CIRCUIT.to_string())?;
    Ok(rel)
}

/// The folder named on the command line (`mitos path/to/project`), opened at start.
#[tauri::command]
fn startup_folder() -> Option<String> {
    let path = PathBuf::from(std::env::args_os().nth(1)?).canonicalize().ok()?;
    path.is_dir().then(|| path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![list_circuits, read_text, write_text, init_project, startup_folder])
        .run(tauri::generate_context!())
        .expect("error while running Mitos");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        (dir, root)
    }

    #[test]
    fn paths_outside_the_project_are_refused() {
        let (_dir, root) = project();
        for bad in ["../x.mitos", "/etc/passwd", "a/../../x", ""] {
            assert!(resolve(&root, bad).is_err(), "{bad} should be refused");
        }
        assert!(resolve(&root, "sub/ok.mitos").is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_out_of_the_project_are_refused() {
        let (dir, root) = project();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("secret.mitos"), "{}").unwrap();
        std::os::unix::fs::symlink(outside.path().join("secret.mitos"), dir.path().join("link.mitos")).unwrap();
        assert!(read_text(root, "link.mitos".into()).is_err());
    }

    #[test]
    fn a_new_project_gets_a_main_circuit_once() {
        let (dir, root) = project();
        assert_eq!(init_project(root.clone()).unwrap(), "main.mitos");
        let text = fs::read_to_string(dir.path().join("main.mitos")).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(json["format"], "mitos/1");
        write_text(root.clone(), "main.mitos".into(), "{\"kept\":true}".into()).unwrap();
        init_project(root.clone()).unwrap();
        assert_eq!(read_text(root, "main.mitos".into()).unwrap(), "{\"kept\":true}");
    }

    #[test]
    fn circuits_are_listed_root_first_skipping_hidden_and_build_folders() {
        let (dir, root) = project();
        for rel in ["b.mitos", "a/c.mitos", ".hidden/d.mitos", "node_modules/e.mitos", "notes.txt"] {
            write_text(root.clone(), rel.into(), "{}".into()).unwrap();
        }
        assert_eq!(list_circuits(root).unwrap(), vec!["b.mitos", "a/c.mitos"]);
        assert!(!dir.path().join(".b.mitos.saving").exists());
    }
}
