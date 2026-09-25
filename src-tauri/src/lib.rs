use std::process::Command;
use serde::Serialize;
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
use uiautomation::actions::SelectionItem;
use uiautomation::patterns::UISelectionItemPattern;
use uiautomation::UIAutomation;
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

    if length == 0 {
        return Ok("Unknown".to_string());
    }

    Ok(String::from_utf16_lossy(&buffer[..length as usize]))
}
#[tauri::command]
fn get_active_application() -> Result<String, String> {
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
#[derive(Serialize)]
struct Application {
    name: String,
    path: String,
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
#[tauri::command]
fn get_selected_app() -> Result<String, String> {
    std::thread::spawn(|| {
        let automation =
            UIAutomation::new().map_err(|error| error.to_string())?;

        let element = automation
            .get_focused_element()
            .map_err(|error| error.to_string())?;

        let pattern = element
            .get_pattern::<UISelectionItemPattern>()
            .map_err(|error| error.to_string())?;

        let selected = pattern
            .is_selected()
            .map_err(|error| error.to_string())?;

        if !selected {
            return Err("Focused item is not selected".to_string());
        }

        element.get_name().map_err(|error| error.to_string())
    })
    .join()
    .map_err(|_| "UI Automation thread panicked".to_string())?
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
            list_applications,
            get_active_window,
            get_active_application,
            get_running_applications,
            select_active_application,
            get_selected_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}