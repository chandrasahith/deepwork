use std::process::Command;
use serde::Serialize;
use tauri::Manager;
use std::fs;
use std::path::PathBuf;
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow,
    GetWindowTextW,
    GetWindowThreadProcessId,
};

use windows::Win32::System::Threading::{
    OpenProcess,
    QueryFullProcessImageNameW,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::System::ProcessStatus::{
    EnumProcesses,
};

#[tauri::command]
fn open_apps_folder() -> Result<(), String> {
    Command::new("explorer.exe")
        .arg("shell:AppsFolder")
        .spawn()
        .map_err(|error| error.to_string())?;

    Ok(())
}
#[tauri::command]
fn get_active_window() -> Result<String, String> {
    let window = unsafe { GetForegroundWindow() };

    if window.0.is_null() {
        return Err("No foreground window found".to_string());
    }

    let mut buffer = [0u16; 512];

    let length = unsafe {
        GetWindowTextW(window, &mut buffer)
    };

    let title = if length == 0 {
        "Unknown".to_string()
    } else {
        String::from_utf16_lossy(&buffer[..length as usize])
    };

    let mut process_id = 0u32;

    unsafe {
        GetWindowThreadProcessId(window, Some(&mut process_id));
    }

    println!(
        "Foreground window: title='{}', process_id={}",
        title,
        process_id
    );

    Ok(title)
}
#[tauri::command]
fn get_active_application() -> Result<String, String> {
    let window = unsafe { GetForegroundWindow() };

    if window.0.is_null() {
        return Err("No foreground window found".to_string());
    }

    // Get the foreground window title.
    let mut title_buffer = [0u16; 512];

    let title_length = unsafe {
        GetWindowTextW(window, &mut title_buffer)
    };

    let title = if title_length > 0 {
        String::from_utf16_lossy(
            &title_buffer[..title_length as usize]
        )
    } else {
        String::new()
    };

    // Get the foreground window's process ID.
    let mut process_id = 0u32;

    unsafe {
        GetWindowThreadProcessId(window, Some(&mut process_id));
    }

    if process_id == 0 {
        return Err("Could not get process ID".to_string());
    }

    // Get the executable path.
    let process = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            process_id,
        )
    }
    .map_err(|error| error.to_string())?;

    let mut path_buffer = [0u16; 1024];
    let mut size = path_buffer.len() as u32;

    unsafe {
        QueryFullProcessImageNameW(
            process,
            windows::Win32::System::Threading::PROCESS_NAME_FORMAT(0),
            windows::core::PWSTR(path_buffer.as_mut_ptr()),
            &mut size,
        )
    }
    .map_err(|error| error.to_string())?;

    let executable_path =
        String::from_utf16_lossy(&path_buffer[..size as usize]);

    // Return both values, separated by a pipe.
    Ok(format!("{}|{}", title, executable_path))
}
#[tauri::command]
fn select_active_application() -> Result<String, String> {
    let window = unsafe { GetForegroundWindow() };

    if window.0.is_null() {
        return Err("No foreground window found".to_string());
    }

    let mut process_id = 0u32;

    unsafe {
        GetWindowThreadProcessId(window, Some(&mut process_id));
    }

    if process_id == 0 {
        return Err("Could not get process ID".to_string());
    }

    let process = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            false,
            process_id,
        )
    }
    .map_err(|error| error.to_string())?;

    let mut buffer = [0u16; 1024];
    let mut size = buffer.len() as u32;

    unsafe {
        QueryFullProcessImageNameW(
            process,
            windows::Win32::System::Threading::PROCESS_NAME_FORMAT(0),
            windows::core::PWSTR(buffer.as_mut_ptr()),
            &mut size,
        )
    }
    .map_err(|error| error.to_string())?;

    Ok(String::from_utf16_lossy(&buffer[..size as usize]))
}
#[tauri::command]
fn get_running_applications() -> Result<Vec<RunningApplication>, String> {
    let mut process_ids = vec![0u32; 4096];
    let mut bytes_returned = 0u32;

    unsafe {
        EnumProcesses(
            process_ids.as_mut_ptr(),
            (process_ids.len() * std::mem::size_of::<u32>()) as u32,
            &mut bytes_returned,
        )
    }
    .map_err(|error| error.to_string())?;

    let count =
        bytes_returned as usize / std::mem::size_of::<u32>();

    process_ids.truncate(count);

    let mut applications = Vec::new();

    for process_id in process_ids {
        if process_id == 0 {
            continue;
        }

        let process = match unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION,
                false,
                process_id,
            )
        } {
            Ok(process) => process,
            Err(_) => continue,
        };

        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;

        let result = unsafe {
            QueryFullProcessImageNameW(
                process,
                windows::Win32::System::Threading::PROCESS_NAME_FORMAT(0),
                windows::core::PWSTR(buffer.as_mut_ptr()),
                &mut size,
            )
        };

        if result.is_err() {
            continue;
        }

        applications.push(RunningApplication {
            process_id,
            path: String::from_utf16_lossy(&buffer[..size as usize]),
        });
    }

    Ok(applications)
}
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}
#[tauri::command]
fn save_history(
    app: tauri::AppHandle,
    history: Vec<SessionHistory>,
) -> Result<(), String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;

    fs::create_dir_all(&app_data_dir)
        .map_err(|error| error.to_string())?;

    let history_path = app_data_dir.join("history.json");

    let json = serde_json::to_string_pretty(&history)
        .map_err(|error| error.to_string())?;

    fs::write(history_path, json)
        .map_err(|error| error.to_string())?;

    Ok(())
}
#[tauri::command]
fn load_history(
    app: tauri::AppHandle,
) -> Result<Vec<SessionHistory>, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;

    let history_path = app_data_dir.join("history.json");

    if !history_path.exists() {
        return Ok(Vec::new());
    }

    let json = fs::read_to_string(history_path)
        .map_err(|error| error.to_string())?;

    let history: Vec<SessionHistory> =
        serde_json::from_str(&json)
            .map_err(|error| error.to_string())?;

    Ok(history)
}
#[derive(Serialize)]
struct Application {
    name: String,
    path: String,
}
#[derive(Serialize, serde::Deserialize)]
struct SessionHistory {
    session_date: String,
    started_time: String,
    duration: String,
    focus_time: String,
    selected_apps: Vec<String>,
}
#[derive(Serialize)]
struct RunningApplication {
    process_id: u32,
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
async fn list_applications() -> Result<Vec<Application>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-Command",
                "Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress",
            ])
            .output()
            .map_err(|error| error.to_string())?;

        if !output.status.success() {
            return Err("Could not retrieve Windows app list".to_string());
        }

        let data: serde_json::Value =
            serde_json::from_slice(&output.stdout)
                .map_err(|error| error.to_string())?;

        let entries = match data {
            serde_json::Value::Array(entries) => entries,
            serde_json::Value::Object(_) => vec![data],
            _ => return Err("Unexpected Windows app list".to_string()),
        };

        let mut applications = Vec::new();

        for entry in entries {
            let name = entry
                .get("Name")
                .and_then(|value| value.as_str());

            let app_id = entry
                .get("AppID")
                .and_then(|value| value.as_str());

            if let (Some(name), Some(app_id)) = (name, app_id) {
                applications.push(Application {
                    name: name.to_string(),
                    path: app_id.to_string(),
                });
            }
        }

        applications.sort_by(|a, b| {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        });

        Ok(applications)
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
fn launch_application(app_name: String) -> Result<(), String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "Get-StartApps | ConvertTo-Json -Compress",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        return Err("Could not retrieve Windows app list".to_string());
    }

    let apps: serde_json::Value =
        serde_json::from_slice(&output.stdout)
            .map_err(|error| error.to_string())?;

    let apps = match apps {
        serde_json::Value::Array(apps) => apps,
        serde_json::Value::Object(_) => vec![apps],
        _ => return Err("Unexpected Windows app list".to_string()),
    };

    let app_id = apps
        .iter()
        .find(|app| {
            app.get("Name")
                .and_then(|name| name.as_str())
                .map(|name| name.eq_ignore_ascii_case(&app_name))
                .unwrap_or(false)
        })
        .and_then(|app| app.get("AppID"))
        .and_then(|id| id.as_str())
        .ok_or_else(|| format!("Could not find Windows App ID for {app_name}"))?;

    Command::new("explorer.exe")
        .arg(format!("shell:AppsFolder\\{app_id}"))
        .spawn()
        .map_err(|error| error.to_string())?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            open_apps_folder,
            list_applications,
            get_active_window,
            get_active_application,
            get_running_applications,
            select_active_application,
            launch_application,
            save_history,
            load_history

        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}