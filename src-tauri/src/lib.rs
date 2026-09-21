use std::process::Command;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
#[tauri::command]
fn open_apps_folder() -> Result<(), String> {
    Command::new("explorer.exe")
        .arg("shell:AppsFolder")
        .spawn()
        .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}
#[derive(Serialize)]
struct Application {
    name: String,
    path: String,
}

fn scan_directory(
    directory: PathBuf,
    applications: &mut Vec<Application>,
) {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();

        if path.is_dir() {
            scan_directory(path, applications);
            continue;
        }

        if path
            .extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| extension.eq_ignore_ascii_case("lnk"))
            != Some(true)
        {
            continue;
        }

        let name = match path.file_stem().and_then(|name| name.to_str()) {
            Some(name) => name.to_string(),
            None => continue,
        };

        applications.push(Application {
            name,
            path: path.to_string_lossy().to_string(),
        });
    }
}
#[tauri::command]
fn list_applications() -> Vec<Application> {
    let mut applications = Vec::new();

    if let Ok(app_data) = std::env::var("APPDATA") {
        scan_directory(
            PathBuf::from(app_data)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
            &mut applications,
        );
    }

    if let Ok(program_data) = std::env::var("PROGRAMDATA") {
        scan_directory(
            PathBuf::from(program_data)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
            &mut applications,
        );
    }

    applications.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
    });

    applications
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            open_apps_folder,
            list_applications
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}