use std::sync::Mutex;
use std::sync::OnceLock;
use std::process::Command;
use serde::Serialize;
use tauri::{Manager, Emitter, AppHandle};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::thread;
use std::fs;
use std::path::PathBuf;



use windows::Win32::System::ProcessStatus::EnumProcesses;

use windows::Win32::System::Threading::{
    OpenProcess,
    QueryFullProcessImageNameW,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow,
    GetWindowTextW,
    GetWindowThreadProcessId,
};
use std::collections::HashMap;

struct EmbeddedWindowState {
    hwnd: isize,
    original_parent: isize,
    original_style: isize,
    original_visible: bool,
    launched_by_deepwork: bool,
    external_window: bool,
    original_external_rect: Option<(i32, i32, i32, i32)>,
}

struct EmbeddedWindows {
    windows: HashMap<String, EmbeddedWindowState>,
    active_application: Option<String>,
    applications_visible: bool,
}

static EMBEDDED_WINDOWS: OnceLock<Mutex<EmbeddedWindows>> =
    OnceLock::new();

fn embedded_windows() -> &'static Mutex<EmbeddedWindows> {
    EMBEDDED_WINDOWS.get_or_init(|| {
        Mutex::new(EmbeddedWindows {
            windows: HashMap::new(),
            active_application: None,
            applications_visible: true,
        })
    })
}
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
    println!(
    "FOCUS DEBUG: title='{}', executable='{}', pid={}",
    title, executable_path, process_id
);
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
fn check_focus_lock_support() -> Result<String, String> {
    let admin_check = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    let is_admin = String::from_utf8_lossy(&admin_check.stdout)
        .trim()
        .eq_ignore_ascii_case("true");

    let service_check = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "(Get-Service -Name AppIDSvc -ErrorAction SilentlyContinue).Status",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !service_check.status.success() {
        return Ok(format!(
            "admin={};app_identity=unavailable",
            is_admin
        ));
    }

    let service_status = String::from_utf8_lossy(&service_check.stdout)
        .trim()
        .to_string();

    Ok(format!(
        "admin={};app_identity={}",
        is_admin,
        if service_status.is_empty() {
            "unknown"
        } else {
            &service_status
        }
    ))
}
#[tauri::command]
fn request_focus_lock_admin() -> Result<bool, String> {
    let status = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "$p = Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile','-Command','if ((Get-Service -Name AppIDSvc).Status -ne ''Running'') { Start-Service -Name AppIDSvc }; if ((Get-Service -Name AppIDSvc).Status -eq ''Running'') { exit 0 } else { exit 1 }' -Wait -PassThru; exit $p.ExitCode",
        ])
        .status()
        .map_err(|error| error.to_string())?;

    if status.success() {
        println!("Application Identity service is ready.");
        Ok(true)
    } else {
        println!("Could not prepare Application Identity service.");
        Ok(false)
    }
}
#[tauri::command]
fn prepare_focus_lock() -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "Start-Service -Name AppIDSvc -ErrorAction Stop; (Get-Service -Name AppIDSvc).Status",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not start Application Identity service.".to_string()
        } else {
            error
        });
    }

    let status = String::from_utf8_lossy(&output.stdout)
        .trim()
        .to_string();

    Ok(status)
}
#[tauri::command]
fn get_focus_lock_state() -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "$service = Get-Service -Name AppIDSvc -ErrorAction SilentlyContinue; if ($null -eq $service) { 'unavailable' } else { $service.Status.ToString() }",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        return Err(
            String::from_utf8_lossy(&output.stderr)
                .trim()
                .to_string(),
        );
    }

    Ok(
        String::from_utf8_lossy(&output.stdout)
            .trim()
            .to_string()
    )
}
#[tauri::command]
fn backup_applocker_policy(
    app: tauri::AppHandle,
) -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "$policy = Get-AppLockerPolicy -Local -Xml; if ([string]::IsNullOrWhiteSpace($policy)) { '<AppLockerPolicy Version=\"1\" />' } else { $policy }",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        return Err(
            String::from_utf8_lossy(&output.stderr)
                .trim()
                .to_string(),
        );
    }

    let policy = String::from_utf8_lossy(&output.stdout).to_string();

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;

    fs::create_dir_all(&app_data_dir)
        .map_err(|error| error.to_string())?;

    let backup_path = app_data_dir.join("applocker_backup.xml");

    fs::write(&backup_path, &policy)
        .map_err(|error| error.to_string())?;

    Ok(backup_path.to_string_lossy().to_string())
}
#[tauri::command]
fn create_focus_lock_preview(
    applications: Vec<String>,
) -> Result<String, String> {
    if applications.is_empty() {
        return Err("No applications were selected.".to_string());
    }

    let app_names = applications
        .iter()
        .map(|app| app.replace("'", "''"))
        .collect::<Vec<_>>();

    let app_filter = app_names
        .iter()
        .map(|name| {
            format!(
                "$_.Name -like '*{}*' -or $_.PackageFamilyName -like '*{}*'",
                name, name
            )
        })
        .collect::<Vec<_>>()
        .join(" -or ");

    let start_app_filter = app_names
        .iter()
        .map(|name| {
            format!(
                "$_.Name -like '*{}*' -or $_.AppID -like '*{}*'",
                name, name
            )
        })
        .collect::<Vec<_>>()
        .join(" -or ");

    let command = format!(
        r#"
$foundSomething = $false

# --------------------------------------------------
# 1. Check Windows packaged applications
# --------------------------------------------------

$packages = @(Get-AppxPackage | Where-Object {{ {app_filter} }})

foreach ($package in $packages) {{
    Write-Output "TYPE=PACKAGED"
    Write-Output "PACKAGE=$($package.Name)"
    Write-Output "FAMILY=$($package.PackageFamilyName)"
    $foundSomething = $true
}}

# --------------------------------------------------
# 2. Check normal desktop applications registered
#    in the Windows Start Menu
# --------------------------------------------------

$startApps = @(Get-StartApps | Where-Object {{ {start_app_filter} }})

foreach ($startApp in $startApps) {{
    Write-Output "TYPE=DESKTOP"
    Write-Output "START_APP=$($startApp.Name)"
    Write-Output "APP_ID=$($startApp.AppID)"
    $foundSomething = $true
}}

# --------------------------------------------------
# 3. Preview result only
# --------------------------------------------------

if (-not $foundSomething) {{
    Write-Error "None of the selected applications were found."
    exit 1
}}

Write-Output "PREVIEW_ONLY=true"
Write-Output "NO_POLICY_APPLIED=true"
"#,
        app_filter = app_filter,
        start_app_filter = start_app_filter
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &command,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not create Focus Lock preview.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
#[tauri::command]
fn create_focus_lock_rule_preview(
    applications: Vec<String>,
) -> Result<String, String> {
    if applications.is_empty() {
        return Err("No applications were selected.".to_string());
    }

    let app_names = applications
        .iter()
        .map(|app| app.replace("'", "''"))
        .collect::<Vec<_>>();

    let app_filter = app_names
        .iter()
        .map(|name| {
            format!(
                "$_.Name -like '*{}*' -or $_.PackageFamilyName -like '*{}*'",
                name, name
            )
        })
        .collect::<Vec<_>>()
        .join(" -or ");

    let start_app_filter = app_names
        .iter()
        .map(|name| {
            format!(
                "$_.Name -like '*{}*' -or $_.AppID -like '*{}*'",
                name, name
            )
        })
        .collect::<Vec<_>>()
        .join(" -or ");

    let command = format!(
        r#"
Write-Output "RULE_PREVIEW_START"

# --------------------------------------------------
# Packaged applications
# --------------------------------------------------

$packages = @(Get-AppxPackage | Where-Object {{ {app_filter} }})

foreach ($package in $packages) {{
    Write-Output "RULE_TYPE=PACKAGED"
    Write-Output "PACKAGE_NAME=$($package.Name)"
    Write-Output "PACKAGE_FAMILY=$($package.PackageFamilyName)"
}}

# --------------------------------------------------
# Desktop applications
# --------------------------------------------------

$startApps = @(Get-StartApps | Where-Object {{ {start_app_filter} }})

foreach ($startApp in $startApps) {{
    Write-Output "RULE_TYPE=DESKTOP"
    Write-Output "START_APP=$($startApp.Name)"
    Write-Output "APP_ID=$($startApp.AppID)"
}}

if (
    ($packages.Count -eq 0) -and
    ($startApps.Count -eq 0)
) {{
    Write-Error "No supported application targets were found."
    exit 1
}}

Write-Output "PREVIEW_ONLY=true"
Write-Output "NO_POLICY_APPLIED=true"
Write-Output "RULE_PREVIEW_END"
"#,
        app_filter = app_filter,
        start_app_filter = start_app_filter
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &command,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not create Focus Lock rule preview.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
#[tauri::command]
fn resolve_focus_lock_targets(
    applications: Vec<String>,
) -> Result<String, String> {
    if applications.is_empty() {
        return Err("No applications were selected.".to_string());
    }

    let app_names = applications
        .iter()
        .map(|app| app.replace("'", "''"))
        .collect::<Vec<_>>();

    let app_filter = app_names
        .iter()
        .map(|name| {
            format!(
                "$_.BaseName -like '*{}*' -or $_.Name -like '*{}*'",
                name, name
            )
        })
        .collect::<Vec<_>>()
        .join(" -or ");

    let command = format!(
        r#"
$paths = @(
    "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
    "$env:ProgramData\Microsoft\Windows\Start Menu\Programs"
)

$shortcuts = @()

foreach ($path in $paths) {{
    if (Test-Path $path) {{
        $shortcuts += Get-ChildItem -Path $path -Filter *.lnk -Recurse -ErrorAction SilentlyContinue
    }}
}}

$matched = @(
    $shortcuts | Where-Object {{ {app_filter} }}
)

if ($matched.Count -eq 0) {{
    Write-Error "No matching Start Menu shortcuts were found."
    exit 1
}}

$wsh = New-Object -ComObject WScript.Shell

foreach ($shortcut in $matched) {{
    $link = $wsh.CreateShortcut($shortcut.FullName)

    Write-Output "TARGET_PREVIEW_START"
    Write-Output "SHORTCUT=$($shortcut.FullName)"
    Write-Output "TARGET=$($link.TargetPath)"
    Write-Output "ARGUMENTS=$($link.Arguments)"
    Write-Output "WORKING_DIRECTORY=$($link.WorkingDirectory)"
    Write-Output "TARGET_PREVIEW_END"
}}

Write-Output "PREVIEW_ONLY=true"
Write-Output "NO_POLICY_APPLIED=true"
"#,
        app_filter = app_filter
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &command,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not resolve application targets.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
#[tauri::command]
fn inspect_focus_lock_executable(
    executable_path: String,
) -> Result<String, String> {
    if executable_path.trim().is_empty() {
        return Err("Executable path is empty.".to_string());
    }

    let escaped_path = executable_path.replace("'", "''");

    let command = format!(
        r#"
$path = '{}'

if (-not (Test-Path -LiteralPath $path)) {{
    Write-Error "Executable was not found: $path"
    exit 1
}}

$fileInfo = Get-AppLockerFileInformation -Path $path

Write-Output "EXECUTABLE_INSPECTION_START"
Write-Output "PATH=$path"

Write-Output "FILE_INFO_TYPE=$($fileInfo.GetType().FullName)"

Write-Output "FILE_INFO:"
$fileInfo | Format-List * | Out-String | Write-Output

Write-Output "FILE_INFO_XML:"
$fileInfo | ConvertTo-Xml -As String -Depth 5 | Write-Output

Write-Output "PREVIEW_ONLY=true"
Write-Output "NO_POLICY_APPLIED=true"
Write-Output "EXECUTABLE_INSPECTION_END"
"#,
        escaped_path
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &command,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not inspect executable.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
#[tauri::command]
fn inspect_applocker_policy() -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "$policy = Get-AppLockerPolicy -Effective -Xml; if ([string]::IsNullOrWhiteSpace($policy)) { 'no_policy' } else { $policy }",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not inspect AppLocker policy.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
#[tauri::command]
fn preview_applocker_rule(app_name: String) -> Result<String, String> {
    let safe_name = app_name.replace("'", "''");

    let command = format!(
        r#"
        $package = Get-AppxPackage -AllUsers |
            Where-Object {{ $_.Name -like '*{0}*' -or $_.PackageFamilyName -like '*{0}*' }} |
            Select-Object -First 1

        if ($null -eq $package) {{
            Write-Error "Packaged application not found: {0}"
            exit 1
        }}

        $fileInfo = $package | Get-AppLockerFileInformation

        $policy = $fileInfo |
            New-AppLockerPolicy `
                -RuleType Publisher `
                -User Everyone `
                -RuleNamePrefix "Deepwork Preview" `
                -Xml

        $publisher = $fileInfo.Publisher
        $packageName = $package.Name
        $packageFullName = $package.PackageFullName

        Write-Output "PACKAGE_NAME=$packageName"
        Write-Output "PACKAGE_FULL_NAME=$packageFullName"
        Write-Output "PUBLISHER=$publisher"
        Write-Output "POLICY_XML_BEGIN"
        Write-Output $policy
        Write-Output "POLICY_XML_END"
        "#,
        safe_name
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &command,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        return Err(if error.is_empty() {
            "Could not generate AppLocker preview.".to_string()
        } else {
            error
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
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
    executable: Option<String>,
}
#[derive(Serialize, serde::Deserialize)]
struct SessionHistory {
    #[serde(default)]
    sync_id: String,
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
    executable: Some(path.to_string_lossy().to_string()),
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
                executable: None,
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
fn focus_application(app_name: String) -> Result<(), String> {
    let safe_name = app_name.trim().replace("'", "''");

    if safe_name.is_empty() {
        return Err("Application name cannot be empty.".to_string());
    }

    let script = format!(
        r#"
        $targetName = '{}'
        $normalized = $targetName -replace '[^a-zA-Z0-9]', ''
        $normalized = $normalized.ToLowerInvariant()

        $searchNames = @($targetName)

        switch ($normalized) {{
            'discord' {{
                $searchNames += 'Discord'
            }}
            'calculator' {{
                $searchNames += 'CalculatorApp'
                $searchNames += 'Calculator'
            }}
            'calculatorapp' {{
                $searchNames += 'CalculatorApp'
                $searchNames += 'Calculator'
            }}
            'chrome' {{
                $searchNames += 'chrome'
            }}
            'googlechrome' {{
                $searchNames += 'chrome'
            }}
            'edge' {{
                $searchNames += 'msedge'
            }}
            'microsoftedge' {{
                $searchNames += 'msedge'
            }}
            'vscode' {{
                $searchNames += 'Code'
            }}
            'visualstudiocode' {{
                $searchNames += 'Code'
            }}
        }}

        $processes = @(
            Get-Process -ErrorAction SilentlyContinue |
            Where-Object {{
                $_.MainWindowHandle -ne 0 -and (
                    $_.ProcessName -in $searchNames -or
                    $_.MainWindowTitle -like "*$targetName*"
                )
            }} |
            Sort-Object {{
                if ($_.ProcessName -in $searchNames) {{ 0 }} else {{ 1 }}
            }}
        )

        if ($processes.Count -eq 0) {{
            Write-Error "No visible window found for $targetName"
            exit 1
        }}

        $shell = New-Object -ComObject WScript.Shell

        foreach ($process in $processes) {{
            if ($shell.AppActivate($process.Id)) {{
                exit 0
            }}
        }}

        Write-Error "Windows could not activate a window for $targetName"
        exit 2
        "#,
        safe_name
    );

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &script,
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if output.status.success() {
        Ok(())
    } else {
        let error = String::from_utf8_lossy(&output.stderr)
            .trim()
            .to_string();

        Err(format!(
            "Could not focus {}. {}",
            app_name,
            if error.is_empty() {
                "No matching window could be activated.".to_string()
            } else {
                error
            }
        ))
    }
}

#[tauri::command]
fn launch_application(app_name: String) -> Result<Vec<u32>, String> {
    let app_name = app_name.trim().to_string();

    if app_name.is_empty() {
        return Err("Application name cannot be empty.".to_string());
    }

    // Keep the pre-session process snapshot so End Session can distinguish
    // apps already open on the desktop from apps started for this session.
    let preexisting_process_ids = get_running_applications()?
        .into_iter()
        .map(|application| application.process_id)
        .collect::<Vec<_>>();

    // Reuse an existing application window when possible.
    if focus_application(app_name.clone()).is_ok() {
        return Ok(preexisting_process_ids);
    }

    // No existing window could be activated, so try launching the app.
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-StartApps | ConvertTo-Json -Compress",
        ])
        .output()
        .map_err(|error| error.to_string())?;

    if !output.status.success() {
        return Err("Could not retrieve Windows app list.".to_string());
    }

    let apps: serde_json::Value =
        serde_json::from_slice(&output.stdout)
            .map_err(|error| error.to_string())?;

    let apps = match apps {
        serde_json::Value::Array(apps) => apps,
        serde_json::Value::Object(_) => vec![apps],
        _ => return Err("Unexpected Windows app list.".to_string()),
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
        .ok_or_else(|| {
            format!("Could not find Windows App ID for {app_name}")
        })?;

    Command::new("explorer.exe")
        .arg(format!("shell:AppsFolder\\{app_id}"))
        .spawn()
        .map_err(|error| error.to_string())?;

    Ok(preexisting_process_ids)
}
#[cfg(target_os = "windows")]
#[tauri::command]
fn find_application_window(
    process_name: String,
) -> Result<Option<isize>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, IsWindowVisible,
        GetWindowThreadProcessId,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::LPARAM;

    struct SearchData {
        process_name: String,
        prefer_discord_title: bool,
        best_window: Option<isize>,
        best_score: i32,
    }

    unsafe extern "system" fn enum_window(
        hwnd: HWND,
        lparam: LPARAM,
    ) -> BOOL {
        let data = unsafe {
            &mut *(lparam.0 as *mut SearchData)
        };

        let mut process_id = 0u32;

        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut process_id));
        }

        if process_id == 0 {
            return BOOL(1);
        }

        let process = match unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION,
                false,
                process_id,
            )
        } {
            Ok(process) => process,
            Err(_) => return BOOL(1),
        };

        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;

        if unsafe {
    QueryFullProcessImageNameW(
        process,
        windows::Win32::System::Threading::PROCESS_NAME_FORMAT(0),
        PWSTR(buffer.as_mut_ptr()),
        &mut size,
    )
}
.is_err()
{
    return BOOL(1);
}

        let executable = String::from_utf16_lossy(
            &buffer[..size as usize],
        );

        let executable = executable
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or("")
            .to_lowercase();

        if executable != data.process_name {
            return BOOL(1);
        }

        let title_length = unsafe {
            GetWindowTextLengthW(hwnd)
        };

        let mut title_buffer = [0u16; 512];
        let copied_length = if title_length > 0 {
            unsafe { GetWindowTextW(hwnd, &mut title_buffer) }
        } else {
            0
        };
        let title = String::from_utf16_lossy(
            &title_buffer[..copied_length.max(0) as usize],
        )
        .to_lowercase();

        // Discord and other Chromium apps create helper windows with their
        // own process IDs. Never treat those helpers as the app's main UI.
        if [
            "discord overlay input trap",
            "dde server window",
            "default ime",
            "msctfime ui",
        ]
        .iter()
        .any(|helper| title.contains(helper))
        {
            return BOOL(1);
        }

        let visible = unsafe { IsWindowVisible(hwnd).as_bool() };
        if title.is_empty() && !visible {
            return BOOL(1);
        }

        // A titled Discord main window can be hidden/minimized after a prior
        // session. Prefer its branded title over invisible helper windows,
        // then prefer visible titled windows for other applications.
        let mut score = if title.is_empty() { 1 } else { 10 };
        if visible {
            score += 100;
        }
        if data.prefer_discord_title && title.contains("discord") {
            score += 200;
        }

        if score > data.best_score {
            data.best_score = score;
            data.best_window = Some(hwnd.0 as isize);
        }

        BOOL(1)
    }

    // Accept either an executable name/path (e.g. mspaint.exe) or a
    // Windows display name (e.g. Paint). Packaged Windows apps often use
    // executable names that differ from their Start Menu display names.
    let requested_name = process_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&process_name)
        .trim()
        .to_lowercase();

    let expected_exe = match requested_name.as_str() {
        "paint" | "microsoft paint" => "mspaint.exe".to_string(),
        "notepad" => "notepad.exe".to_string(),
        "discord" => "discord.exe".to_string(),
        "google chrome" | "chrome" => "chrome.exe".to_string(),
        "microsoft edge" | "edge" => "msedge.exe".to_string(),
        "visual studio code" | "vs code" | "vscode" => "code.exe".to_string(),
        "calculator" | "windows calculator" => "calculatorapp.exe".to_string(),
        _ if requested_name.ends_with(".exe") => requested_name,
        _ => format!("{requested_name}.exe"),
    };

    let mut data = SearchData {
        prefer_discord_title: expected_exe == "discord.exe",
        process_name: expected_exe,
        best_window: None,
        best_score: 0,
    };

    unsafe {
        EnumWindows(
            Some(enum_window),
            LPARAM(&mut data as *mut SearchData as isize),
        )
    }
    .map_err(|error| format!("EnumWindows failed: {error:?}"))?;

    Ok(data.best_window)
}
#[cfg(target_os = "windows")]
#[tauri::command]
fn diagnose_application_window(process_name: String) -> Result<String, String> {
    use windows::Win32::Foundation::{HWND, LPARAM};
use windows::core::{BOOL, PWSTR};
    use windows::Win32::System::ProcessStatus::EnumProcesses;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextW, GetWindowTextLengthW,
        GetWindowThreadProcessId, IsWindow, IsWindowVisible,
    };
    

    let expected = process_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&process_name)
        .trim()
        .to_lowercase();

    let mut process_ids = vec![0u32; 8192];
    let mut bytes_returned = 0u32;
    unsafe {
        EnumProcesses(
            process_ids.as_mut_ptr(),
            (process_ids.len() * std::mem::size_of::<u32>()) as u32,
            &mut bytes_returned,
        )
    }
    .map_err(|error| format!("EnumProcesses failed: {error}"))?;

    let process_count = bytes_returned as usize / std::mem::size_of::<u32>();
    process_ids.truncate(process_count);
    let mut matching_pids = Vec::new();
    let mut report = format!("[Deepwork DIAG] target={expected}\n");

    for pid in process_ids {
        if pid == 0 { continue; }
        let process = match unsafe {
            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
        } {
            Ok(handle) => handle,
            Err(_) => continue,
        };
        let mut path = [0u16; 1024];
        let mut size = path.len() as u32;
        if unsafe {
            QueryFullProcessImageNameW(
                process,
                windows::Win32::System::Threading::PROCESS_NAME_FORMAT(0),
                PWSTR(path.as_mut_ptr()),
                &mut size,
            )
        }.is_err() { continue; }
        let full_path = String::from_utf16_lossy(&path[..size as usize]);
        let exe = full_path.rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
        if exe == expected {
            matching_pids.push(pid);
            report.push_str(&format!("PROCESS pid={pid} exe={exe} path={full_path}\n"));
        }
    }
    if matching_pids.is_empty() {
        report.push_str("PROCESS_NOT_FOUND=true\n");
    }

    struct WindowData { pids: Vec<u32>, lines: Vec<String> }
    unsafe extern "system" fn collect_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let data = unsafe { &mut *(lparam.0 as *mut WindowData) };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)); }
        if !data.pids.contains(&pid) { return BOOL(1); }
        let title_len = unsafe { GetWindowTextLengthW(hwnd) }.max(0) as usize;
        let mut title_buf = vec![0u16; title_len.saturating_add(2).min(2048)];
        let copied = if title_buf.len() > 1 {
            unsafe { GetWindowTextW(hwnd, &mut title_buf) }.max(0) as usize
        } else { 0 };
        let title = String::from_utf16_lossy(&title_buf[..copied]);
        let visible = unsafe { IsWindowVisible(hwnd).as_bool() };
        let valid = unsafe { IsWindow(Some(hwnd)).as_bool() };
        data.lines.push(format!(
            "WINDOW hwnd=0x{:X} pid={} valid={} visible={} title={:?}",
            hwnd.0 as isize, pid, valid, visible, title
        ));
        BOOL(1)
    }

    let mut window_data = WindowData { pids: matching_pids, lines: Vec::new() };
    unsafe {
        EnumWindows(Some(collect_window), LPARAM(&mut window_data as *mut WindowData as isize))
    }.map_err(|error| format!("Window enumeration failed: {error}"))?;
    if window_data.lines.is_empty() {
        report.push_str("NO_TOP_LEVEL_WINDOWS_FOR_PROCESS=true\n");
    } else {
        for line in window_data.lines { report.push_str(&line); report.push('\n'); }
    }

    let state = embedded_windows().lock().map_err(|error| error.to_string())?;
    if let Some((key, entry)) = state.windows.iter().find(|(key, _)| {
        key.eq_ignore_ascii_case(&expected) || key.to_lowercase().ends_with(&expected)
    }) {
        let hwnd = HWND(entry.hwnd as *mut _);
        report.push_str(&format!(
            "STORED_WINDOW key={} hwnd=0x{:X} valid={} visible={} active={}\n",
            key,
            entry.hwnd,
            unsafe { IsWindow(Some(hwnd)).as_bool() },
            unsafe { IsWindowVisible(hwnd).as_bool() },
            state.active_application.as_deref().unwrap_or("")
        ));
    } else {
        report.push_str("STORED_WINDOW_NOT_FOUND=true\n");
    }

    eprintln!("{report}");
    Ok(report)
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn active_embedded_window_is_valid() -> Result<Option<bool>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::IsWindow;

    let state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;
    let Some(active_key) = state.active_application.as_ref() else {
        return Ok(None);
    };
    let Some(embedded) = state.windows.get(active_key) else {
        return Ok(None);
    };

    let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);
    Ok(Some(unsafe { IsWindow(Some(hwnd)).as_bool() }))
}

#[tauri::command]
fn get_deepwork_window_handle(
    window: tauri::WebviewWindow,
) -> Result<isize, String> {
    use windows::Win32::Foundation::HWND;

    let hwnd: HWND = window.hwnd()
        .map_err(|error| error.to_string())?;

    Ok(hwnd.0 as isize)
}
#[cfg(target_os = "windows")]
#[tauri::command]
async fn embed_application_window(
    app: tauri::WebviewWindow,
    process_name: String,
    preexisting_process_ids: Vec<u32>,
) -> Result<String, String> {
    println!("[EMBED DEBUG] Tauri embed command called");
    let parent_hwnd = app
        .hwnd()
        .map_err(|error| error.to_string())?
        .0 as isize;

    tauri::async_runtime::spawn_blocking(move || {
        embed_application_window_blocking(parent_hwnd, process_name, preexisting_process_ids)
    })
    .await
    .map_err(|error| format!("Embedding task failed: {error}"))?
}
#[cfg(target_os = "windows")]
fn embed_application_window_blocking(
    parent_hwnd: isize,
    process_name: String,
    preexisting_process_ids: Vec<u32>,
) -> Result<String, String> {
    println!("[EMBED DEBUG] Entered embed_application_window_blocking");
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetParent, GetWindowLongPtrW, IsWindow, SetParent,
        SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_STYLE, HWND_TOP, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SW_HIDE, SW_SHOW,
        WS_CHILD, WS_POPUP,
    };

    let key = process_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&process_name)
        .to_lowercase();

    // The app may launch before its top-level window is created. Retry for
    // up to 10 seconds, and preserve useful errors from the window search.
    let mut child_hwnd: Option<isize> = None;
    let mut last_search_error: Option<String> = None;

    for attempt in 1..=20 {
        match find_application_window(process_name.clone()) {
            Ok(Some(hwnd)) => {
                println!(
                    "[EMBED DEBUG] Found window for '{}' on attempt {}/20: {:?}",
                    process_name, attempt, hwnd
                );
                child_hwnd = Some(hwnd);
                break;
            }
            Ok(None) => {
                println!(
                    "[EMBED DEBUG] No window for '{}' on attempt {}/20",
                    process_name, attempt
                );
            }
            Err(error) => {
                eprintln!(
                    "[EMBED DEBUG] Window search failed for '{}' on attempt {}/20: {}",
                    process_name, attempt, error
                );
                last_search_error = Some(error);
            }
        }

        if attempt < 20 {
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    }

    let child_hwnd = child_hwnd.ok_or_else(|| {
        let detail = last_search_error
            .map(|error| format!(" Last search error: {error}"))
            .unwrap_or_default();
        format!(
            "Application window not found after 10 seconds for '{}'. Check that the process name matches its executable.{}",
            process_name, detail
        )
    })?;

    let child = HWND(child_hwnd as *mut std::ffi::c_void);
    let parent = HWND(parent_hwnd as *mut std::ffi::c_void);
    let mut process_id = 0u32;
    unsafe {
        GetWindowThreadProcessId(child, Some(&mut process_id));
    }
    let launched_by_deepwork = !preexisting_process_ids.contains(&process_id);

    let mut state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    if !unsafe { IsWindow(Some(child)).as_bool() } {
        return Err("The application window no longer exists".to_string());
    }

    // If this window is already embedded, activate it and raise it.
    if state.windows.contains_key(&key) {
        for (existing_key, embedded) in &state.windows {
            let hwnd = HWND(
                embedded.hwnd as *mut std::ffi::c_void
            );

            unsafe {
                if existing_key == &key {
                    SetWindowPos(
    child,
    Some(HWND_TOP),
    0,
    0,
    1,
    1,
    SWP_FRAMECHANGED | SWP_NOACTIVATE,
)
                    .map_err(|error| error.to_string())?;

                    let _ = ShowWindow(
                        hwnd,
                        if state.applications_visible { SW_SHOW } else { SW_HIDE },
                    );
                } else {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
            }
        }

        state.active_application = Some(key);

        return Ok("Application window activated".to_string());
    }

    // Save the original parent and window style for restoration.
    let original_parent: isize;
    let original_style: isize;
    let original_visible: bool;

    unsafe {
        original_parent = match GetParent(child) {
            Ok(hwnd) => hwnd.0 as isize,
            Err(_) => 0,
        };

        original_style = GetWindowLongPtrW(child, GWL_STYLE);
        original_visible = windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(child).as_bool();

        let new_style =
            (original_style & !(WS_POPUP.0 as isize))
                | (WS_CHILD.0 as isize);

        SetWindowLongPtrW(child, GWL_STYLE, new_style);

        if let Err(error) = SetParent(child, Some(parent)) {
            SetWindowLongPtrW(child, GWL_STYLE, original_style);

            return Err(format!(
                "Failed to attach application window: {error}"
            ));
        }
println!("[Deepwork DEBUG] Reached parent verification");

let actual_parent = match GetParent(child) {
    Ok(hwnd) => hwnd,
    Err(error) => {
        let old_parent = if original_parent == 0 {
            None
        } else {
            Some(HWND(
                original_parent as *mut std::ffi::c_void
            ))
        };

        let _ = SetParent(child, old_parent);
        SetWindowLongPtrW(child, GWL_STYLE, original_style);

        return Err(format!(
            "Failed to verify application parent: {error}"
        ));
    }
};

println!("[Deepwork DEBUG] Child HWND: {:?}", child);
println!("[Deepwork DEBUG] Requested parent HWND: {:?}", parent);
println!("[Deepwork DEBUG] Actual parent HWND: {:?}", actual_parent);

if actual_parent != parent {
    let old_parent = if original_parent == 0 {
        None
    } else {
        Some(HWND(
            original_parent as *mut std::ffi::c_void
        ))
    };

    let _ = SetParent(child, old_parent);
    SetWindowLongPtrW(child, GWL_STYLE, original_style);

    return Err(format!(
        "Parent verification failed. Expected: {:?}, Actual: {:?}",
        parent,
        actual_parent
    ));
}

        // IMPORTANT:
        // HWND_TOP raises the embedded application above sibling
        // native windows, including the WebView window where possible.
        if let Err(error) = SetWindowPos(
            child,
            Some(HWND_TOP),
            0,
            0,
            800,
            600,
            SWP_FRAMECHANGED | SWP_NOACTIVATE,
        ) {
            let old_parent = if original_parent == 0 {
                None
            } else {
                Some(HWND(
                    original_parent as *mut std::ffi::c_void
                ))
            };

            let _ = SetParent(child, old_parent);
            SetWindowLongPtrW(child, GWL_STYLE, original_style);

            return Err(format!(
                "Failed to position application window: {error}"
            ));
        }

        // Hide previously embedded applications.
        for embedded in state.windows.values() {
            let hwnd = HWND(
                embedded.hwnd as *mut std::ffi::c_void
            );

            let _ = ShowWindow(hwnd, SW_HIDE);
        }

        let _ = ShowWindow(
            child,
            if state.applications_visible { SW_SHOW } else { SW_HIDE },
        );
    }

    state.windows.insert(
        key.clone(),
        EmbeddedWindowState {
            hwnd: child_hwnd,
            original_parent,
            original_style,
            original_visible,
            launched_by_deepwork,
            external_window: false,
            original_external_rect: None,
        },
    );

    state.active_application = Some(key);

    println!(
        "[Deepwork] Embedded application: {}",
        process_name
    );

    Ok("Application window attached to Deepwork".to_string())
}
#[cfg(target_os = "windows")]
#[tauri::command]
fn register_external_application_window(
    process_name: String,
    preexisting_process_ids: Vec<u32>,
) -> Result<String, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetParent, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsWindow, IsWindowVisible, ShowWindow,
        GWL_STYLE, SW_HIDE, SW_SHOW,
    };

    let key = process_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&process_name)
        .to_lowercase();
    let mut found = None;
    for attempt in 0..20 {
        if let Some(hwnd) = find_application_window(process_name.clone())? {
            found = Some(hwnd);
            break;
        }
        if attempt < 19 {
            thread::sleep(std::time::Duration::from_millis(500));
        }
    }
    let hwnd_value = found.ok_or_else(|| format!(
        "Application window not found after 10 seconds for '{process_name}'."
    ))?;
    let hwnd = HWND(hwnd_value as *mut std::ffi::c_void);
    if !unsafe { IsWindow(Some(hwnd)).as_bool() } {
        return Err(format!("Application window for '{process_name}' closed during startup"));
    }
    let mut process_id = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut process_id)); }
    let (original_parent, original_style, original_visible, original_external_rect) = unsafe {
        let mut rect = windows::Win32::Foundation::RECT::default();
        let original_rect = if GetWindowRect(hwnd, &mut rect).is_ok() {
            Some((rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top))
        } else {
            None
        };
        (
            GetParent(hwnd).map(|parent| parent.0 as isize).unwrap_or(0),
            GetWindowLongPtrW(hwnd, GWL_STYLE),
            IsWindowVisible(hwnd).as_bool(),
            original_rect,
        )
    };
    let mut state = embedded_windows().lock().map_err(|error| error.to_string())?;
    for existing in state.windows.values() {
        unsafe { let _ = ShowWindow(HWND(existing.hwnd as *mut std::ffi::c_void), SW_HIDE); }
    }
    unsafe { let _ = ShowWindow(hwnd, if state.applications_visible { SW_SHOW } else { SW_HIDE }); }
    state.windows.insert(key.clone(), EmbeddedWindowState {
        hwnd: hwnd_value,
        original_parent,
        original_style,
        original_visible,
        launched_by_deepwork: !preexisting_process_ids.contains(&process_id),
        external_window: true,
        original_external_rect,
    });
    state.active_application = Some(key);
    Ok(format!("Application window registered without embedding: {process_name}"))
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn switch_embedded_application(
    process_name: String,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, SetWindowPos, ShowWindow, HWND_TOP, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOACTIVATE, SW_HIDE, SW_SHOW,
    };

    let key = process_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&process_name)
        .to_lowercase();

    let mut state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    if !state.windows.contains_key(&key) {
        return Err(format!(
            "Application is not embedded: {process_name}"
        ));
    }

    for (existing_key, embedded) in &state.windows {
        let hwnd = HWND(
            embedded.hwnd as *mut std::ffi::c_void
        );

        if !unsafe { IsWindow(Some(hwnd)).as_bool() } {
            continue;
        }

        unsafe {
            if existing_key == &key && state.applications_visible {
                let _ = ShowWindow(hwnd, SW_SHOW);
                if !embedded.external_window {
                    SetWindowPos(
                        hwnd,
                        Some(HWND_TOP),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    ).map_err(|error| format!("Could not raise selected application: {error}"))?;
                }
            } else {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
    }

    state.active_application = Some(key);

    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn focus_deepwork_window(app: tauri::WebviewWindow) -> Result<(), String> {
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, IsIconic, SetForegroundWindow,
        SetWindowPos, ShowWindow, HWND_TOP, SW_RESTORE, SW_SHOW, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE,
    };

    let target = app.hwnd().map_err(|error| error.to_string())?;
    unsafe {
        let current_thread = GetCurrentThreadId();
        let foreground = GetForegroundWindow();
        let foreground_thread = if foreground.0.is_null() {
            0
        } else {
            GetWindowThreadProcessId(foreground, None)
        };
        let target_thread = GetWindowThreadProcessId(target, None);
        let mut attached = Vec::new();
        for thread_id in [foreground_thread, target_thread] {
            if thread_id != 0
                && thread_id != current_thread
                && !attached.contains(&thread_id)
                && AttachThreadInput(current_thread, thread_id, true).as_bool()
            {
                attached.push(thread_id);
            }
        }

        let _ = ShowWindow(target, if IsIconic(target).as_bool() { SW_RESTORE } else { SW_SHOW });
        let _ = SetWindowPos(
            target,
            Some(HWND_TOP),
            0,
            0,
            0,
            0,
            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
        );
        let focused = SetForegroundWindow(target).as_bool();
        for thread_id in attached {
            let _ = AttachThreadInput(current_thread, thread_id, false);
        }
        if focused {
            Ok(())
        } else {
            Err("Windows did not allow DeepWork to take focus".to_string())
        }
    }
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn focus_embedded_application(
    app: tauri::WebviewWindow,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{
        AttachThreadInput,
        GetCurrentThreadId,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::SetFocus;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow,
        GetParent,
        GetWindowLongPtrW,
        GetWindowThreadProcessId,
        IsIconic,
        IsWindow,
        IsZoomed,
        SetForegroundWindow,
        SetParent,
        SetWindowLongPtrW,
        SetWindowPos,
        ShowWindow,
        GWL_STYLE,
        HWND_TOP,
        SWP_FRAMECHANGED,
        SWP_NOACTIVATE,
        SW_RESTORE,
        SW_SHOW,
        SW_SHOWMAXIMIZED,
        WS_CHILD,
        WS_POPUP,
    };

    let parent = app.hwnd().map_err(|error| error.to_string())?;

    // Take a snapshot without keeping the global state mutex while calling
    // EnumWindows. The target app may have destroyed/recreated its HWND.
    let (active_key, applications_visible) = {
        let state = embedded_windows()
            .lock()
            .map_err(|error| error.to_string())?;
        (
            state.active_application.clone()
                .ok_or_else(|| "No embedded application is active".to_string())?,
            state.applications_visible,
        )
    };

    if !applications_visible {
        return Ok(());
    }

    let (current_hwnd, launched_by_deepwork, original_visible, external_window, original_external_rect) = {
        let state = embedded_windows()
            .lock()
            .map_err(|error| error.to_string())?;
        state.windows.get(&active_key)
            .map(|entry| (
                entry.hwnd,
                entry.launched_by_deepwork,
                entry.original_visible,
                entry.external_window,
                entry.original_external_rect,
            ))
            .ok_or_else(|| "The active embedded application was not found".to_string())?
    };

    let mut child = HWND(current_hwnd as *mut std::ffi::c_void);
    let current_is_valid = unsafe { IsWindow(Some(child)).as_bool() };

    if !current_is_valid {
        eprintln!(
            "[Deepwork EMBED] Stored HWND for '{}' is stale; searching for its replacement",
            active_key
        );

        let replacement = find_application_window(active_key.clone())?
            .ok_or_else(|| format!(
                "The window for '{}' was destroyed and no replacement window was found",
                active_key
            ))?;
        child = HWND(replacement as *mut std::ffi::c_void);

        if !unsafe { IsWindow(Some(child)).as_bool() } {
            return Err(format!(
                "The replacement window for '{}' disappeared during recovery",
                active_key
            ));
        }

        // Capture restoration information from the replacement HWND before
        // reparenting it. Never reuse the old HWND's parent/style metadata.
        let (original_parent, original_style) = unsafe {
            let old_parent = GetParent(child)
                .map(|hwnd| hwnd.0 as isize)
                .unwrap_or(0);
            (old_parent, GetWindowLongPtrW(child, GWL_STYLE))
        };

        if external_window {
            // A top-level app such as MyASUS may replace its HWND during
            // startup. Track the replacement without reparenting it.
            let state = embedded_windows()
                .lock()
                .map_err(|error| error.to_string())?;
            unsafe {
                for (key, entry) in &state.windows {
                    let hwnd = if key == &active_key { child } else { HWND(entry.hwnd as *mut std::ffi::c_void) };
                    if IsWindow(Some(hwnd)).as_bool() {
                        let show = state.applications_visible && key == &active_key;
                        let _ = ShowWindow(hwnd, if show { SW_SHOW } else { windows::Win32::UI::WindowsAndMessaging::SW_HIDE });
                    }
                }
            }
            drop(state);
        } else { unsafe {
            let embedded_style =
                (original_style & !(WS_POPUP.0 as isize)) | (WS_CHILD.0 as isize);
            SetWindowLongPtrW(child, GWL_STYLE, embedded_style);
            SetParent(child, Some(parent)).map_err(|error| {
                SetWindowLongPtrW(child, GWL_STYLE, original_style);
                format!("Could not reattach replacement window for '{}': {error}", active_key)
            })?;
            SetWindowPos(
                child,
                Some(HWND_TOP),
                0,
                0,
                800,
                600,
                SWP_FRAMECHANGED | SWP_NOACTIVATE,
            ).map_err(|error| {
                let restore_parent = if original_parent == 0 {
                    None
                } else {
                    Some(HWND(original_parent as *mut std::ffi::c_void))
                };
                let _ = SetParent(child, restore_parent);
                SetWindowLongPtrW(child, GWL_STYLE, original_style);
                format!("Could not position replacement window for '{}': {error}", active_key)
            })?;

            // Hide all other embedded apps and show the refreshed active one.
            let state = embedded_windows()
                .lock()
                .map_err(|error| error.to_string())?;
            for (key, entry) in &state.windows {
                let hwnd = if key == &active_key {
                    child
                } else {
                    HWND(entry.hwnd as *mut std::ffi::c_void)
                };
                if IsWindow(Some(hwnd)).as_bool() {
                    let should_show = state.applications_visible && key == &active_key;
                    let _ = ShowWindow(hwnd, if should_show { SW_SHOW } else { windows::Win32::UI::WindowsAndMessaging::SW_HIDE });
                }
            }
            drop(state);
        }}

        let mut state = embedded_windows()
            .lock()
            .map_err(|error| error.to_string())?;
        state.windows.insert(
            active_key.clone(),
            EmbeddedWindowState {
                hwnd: replacement,
                original_parent,
                original_style,
                original_visible,
                launched_by_deepwork,
                external_window,
                original_external_rect,
            },
        );
        state.active_application = Some(active_key.clone());
        eprintln!("[Deepwork EMBED] Recovered '{}' with new HWND {:?}", active_key, child);
    }

    // Verify the refreshed/stored handle one last time before focusing it.
    if !unsafe { IsWindow(Some(child)).as_bool() } {
        return Err(format!("Active HWND for '{}' is still invalid after recovery", active_key));
    }

    if external_window {
        unsafe {
            let _ = ShowWindow(child, SW_SHOW);
            let _ = SetForegroundWindow(child);
        }
        return Ok(());
    }

    unsafe {
        let current_thread = GetCurrentThreadId();
        let foreground = GetForegroundWindow();
        let foreground_thread = if foreground.0.is_null() {
            0
        } else {
            GetWindowThreadProcessId(foreground, None)
        };
        let parent_thread = GetWindowThreadProcessId(parent, None);
        let child_thread = GetWindowThreadProcessId(child, None);

        let mut attached_threads = Vec::new();
        for thread_id in [foreground_thread, parent_thread, child_thread] {
            if thread_id != 0
                && thread_id != current_thread
                && !attached_threads.contains(&thread_id)
                && AttachThreadInput(current_thread, thread_id, true).as_bool()
            {
                attached_threads.push(thread_id);
            }
        }

        if IsIconic(parent).as_bool() {
            if IsZoomed(parent).as_bool() {
                let _ = ShowWindow(parent, SW_SHOWMAXIMIZED);
            } else {
                let _ = ShowWindow(parent, SW_RESTORE);
            }
        }

        let _ = ShowWindow(child, SW_SHOW);
        let _ = SetWindowPos(
            child,
            Some(HWND_TOP),
            0,
            0,
            0,
            0,
            SWP_NOACTIVATE | windows::Win32::UI::WindowsAndMessaging::SWP_NOMOVE
                | windows::Win32::UI::WindowsAndMessaging::SWP_NOSIZE,
        );
        let foregrounded = SetForegroundWindow(parent).as_bool();
        eprintln!(
            "[Deepwork FOCUS] Active '{}' HWND={:?}; SetForegroundWindow(parent)={}; attached_threads={}",
            active_key, child, foregrounded, attached_threads.len()
        );

        if foregrounded || !attached_threads.is_empty() {
            let _ = SetFocus(Some(child));
        }

        for thread_id in attached_threads {
            let _ = AttachThreadInput(current_thread, thread_id, false);
        }

        let actual_foreground = GetForegroundWindow();
        if actual_foreground != parent {
            eprintln!(
                "[Deepwork FOCUS] Warning: foreground HWND {:?} is not Deepwork HWND {:?}",
                actual_foreground, parent
            );
        }
    }

    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn detach_embedded_window() -> Result<String, String> {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, PostMessageW, SetParent, SetWindowLongPtrW, SetWindowPos,
        ShowWindow, GWL_STYLE, SW_HIDE, SW_RESTORE, SW_SHOW, WM_CLOSE,
        SWP_NOACTIVATE, SWP_NOZORDER,
    };

    let mut state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    if state.windows.is_empty() {
        return Ok("No application windows to restore".to_string());
    }

    // Restore each app to its desktop parent. Keep pre-existing apps open;
    // close only windows whose process was absent before this session.
    let mut close_requested = 0usize;
    for embedded in state.windows.values() {
        let child = HWND(
            embedded.hwnd as *mut std::ffi::c_void
        );

        unsafe {
            if !IsWindow(Some(child)).as_bool() {
                continue;
            }

            let original_parent = if embedded.original_parent == 0 {
                None
            } else {
                Some(HWND(
                    embedded.original_parent
                        as *mut std::ffi::c_void
                ))
            };

            if !embedded.external_window {
                SetParent(child, original_parent)
                    .map_err(|error| format!("Failed to restore original parent: {error}"))?;
                SetWindowLongPtrW(child, GWL_STYLE, embedded.original_style);
            } else if let Some((x, y, width, height)) = embedded.original_external_rect {
                let _ = SetWindowPos(child, None, x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER);
            }

            if embedded.launched_by_deepwork {
                if let Err(error) = PostMessageW(
                    Some(child),
                    WM_CLOSE,
                    WPARAM(0),
                    LPARAM(0),
                ) {
                    eprintln!(
                        "[Deepwork] Could not close session-launched app window {:?}: {error}",
                        child
                    );
                    let _ = ShowWindow(child, SW_SHOW);
                } else {
                    close_requested += 1;
                }
            } else {
                let command = if embedded.original_visible {
                    SW_RESTORE
                } else {
                    SW_HIDE
                };
                let _ = ShowWindow(child, command);
            }
        }
    }

    state.windows.clear();
    state.active_application = None;
    state.applications_visible = true;
    
    Ok(format!(
        "Pre-existing applications restored; close requested for {close_requested} session-launched application(s)"
    ))
}
#[cfg(target_os = "windows")]
#[tauri::command]
fn close_embedded_applications() -> Result<String, String> {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, PostMessageW, WM_CLOSE,
    };

    let mut state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    if state.windows.is_empty() {
        return Ok("No embedded applications to close".to_string());
    }

    let mut close_errors = Vec::new();
    for (key, embedded) in &state.windows {
        let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);
        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                continue;
            }

            if let Err(error) = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) {
                close_errors.push(format!("{key}: {error}"));
            }
        }
    }

    state.windows.clear();
    state.active_application = None;
    state.applications_visible = true;

    if close_errors.is_empty() {
        Ok("Close requests sent to all selected applications".to_string())
    } else {
        Err(format!("Some applications could not be closed: {}", close_errors.join("; ")))
    }
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn set_embedded_applications_visible(visible: bool) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, ShowWindow, SW_HIDE, SW_SHOW,
    };

    let mut state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;
    state.applications_visible = visible;
    let active_key = state.active_application.as_deref();

    for (key, embedded) in &state.windows {
        let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);

        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                continue;
            }

            let should_show = visible && active_key == Some(key.as_str());
            let _ = ShowWindow(hwnd, if should_show { SW_SHOW } else { SW_HIDE });
        }
    }

    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn resize_embedded_window(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, SetWindowPos, HWND_TOP, SWP_FRAMECHANGED, SWP_NOACTIVATE,
    };

    if width <= 0 || height <= 0 {
        return Err(
            "Window width and height must be positive".to_string()
        );
    }

    let state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    let active_key = state
        .active_application
        .as_ref()
        .ok_or_else(|| {
            "No application window is active".to_string()
        })?;

    let embedded = state
        .windows
        .get(active_key)
        .ok_or_else(|| {
            "The active application window was not found".to_string()
        })?;

    let hwnd = HWND(
        embedded.hwnd as *mut std::ffi::c_void
    );

    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() {
            return Err(
                "The embedded application window no longer exists"
                    .to_string()
            );
        }

        // Position the native window and raise it above sibling windows.
        SetWindowPos(
            hwnd,
            Some(HWND_TOP),
            x,
            y,
            width,
            height,
            SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
        .map_err(|error| {
            format!("Failed to resize embedded application: {error}")
        })?;

    }

    Ok(())
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn position_external_application_window(
    app: tauri::WebviewWindow,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), String> {
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, SetWindowPos, HWND_TOP, SWP_NOACTIVATE,
    };

    if width <= 0 || height <= 0 {
        return Err("Window width and height must be positive".to_string());
    }
    let parent = app.hwnd().map_err(|error| error.to_string())?;
    let mut origin = POINT { x: 0, y: 0 };
    unsafe {
        if !ClientToScreen(parent, &mut origin).as_bool() {
            return Err("Could not determine the Deepwork window's screen position".to_string());
        }
    }
    let state = embedded_windows().lock().map_err(|error| error.to_string())?;
    let key = state.active_application.as_deref()
        .ok_or_else(|| "No active application".to_string())?;
    let entry = state.windows.get(key)
        .ok_or_else(|| "Active application window was not found".to_string())?;
    if !entry.external_window {
        return Err("Active application is embedded, not an external window".to_string());
    }
    let hwnd = HWND(entry.hwnd as *mut std::ffi::c_void);
    if !unsafe { IsWindow(Some(hwnd)).as_bool() } {
        return Err("External application window is no longer valid".to_string());
    }
    unsafe {
        SetWindowPos(hwnd, Some(HWND_TOP), origin.x + x, origin.y + y, width, height, SWP_NOACTIVATE)
            .map_err(|error| format!("Could not position external application: {error}"))?;
    }
    Ok(())
}
#[derive(serde::Deserialize)]
struct CutoutRect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

// Rectangles are relative to the embedded window's top-left corner, in physical pixels.
// An empty list removes every cutout.
#[cfg(target_os = "windows")]
#[tauri::command]
fn set_embedded_window_cutouts(rects: Vec<CutoutRect>) -> Result<(), String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, HGDIOBJ, RGN_DIFF,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, IsWindow};

    let state = embedded_windows()
        .lock()
        .map_err(|error| error.to_string())?;

    for embedded in state.windows.values() {
        let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);

        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                continue;
            }

            if rects.is_empty() {
                let _ = SetWindowRgn(hwnd, None, true);
                continue;
            }

            let mut bounds = RECT::default();
            if GetWindowRect(hwnd, &mut bounds).is_err() {
                continue;
            }
            let width = bounds.right - bounds.left;
            let height = bounds.bottom - bounds.top;

            // Start with the whole window, then subtract each hole.
            let region = CreateRectRgn(0, 0, width, height);
            for rect in &rects {
                let hole = CreateRectRgn(
                    rect.x,
                    rect.y,
                    rect.x + rect.width,
                    rect.y + rect.height,
                );
                let _ = CombineRgn(Some(region), Some(region), Some(hole), RGN_DIFF);
                let _ = DeleteObject(HGDIOBJ(hole.0));
            }

            // On success Windows owns `region`, so only delete it on failure.
            if SetWindowRgn(hwnd, Some(region), true) == 0 {
                let _ = DeleteObject(HGDIOBJ(region.0));
            }
        }
    }

    Ok(())
}
// -----------------------------------------------------------------------------
// Deepwork Alt+Tab switcher (Windows only)
// A low-level keyboard hook is required because embedded native applications
// receive keyboard input directly; React key handlers cannot see those keys.
// -----------------------------------------------------------------------------
#[cfg(target_os = "windows")]
mod alt_tab_switcher {
    use super::*;
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use std::sync::mpsc;
    use std::time::Duration;

    const WH_KEYBOARD_LL: i32 = 13;
    const HC_ACTION: i32 = 0;
    const WM_KEYDOWN: u32 = 0x0100;
    const WM_KEYUP: u32 = 0x0101;
    const WM_SYSKEYDOWN: u32 = 0x0104;
    const WM_SYSKEYUP: u32 = 0x0105;
    const WM_QUIT: u32 = 0x0012;
    const PM_NOREMOVE: u32 = 0x0000;
    const VK_TAB: u32 = 0x09;
    const VK_MENU: u32 = 0x12;
    const VK_LMENU: u32 = 0xA4;
    const VK_RMENU: u32 = 0xA5;
    const VK_LWIN: i32 = 0x5B;
    const VK_RWIN: i32 = 0x5C;
    const VK_SHIFT: i32 = 0x10;
    const VK_ESCAPE: u32 = 0x1B;
    // KBDLLHOOKSTRUCT.flags bit set when the event was generated while Alt is down.
    const LLKHF_ALTDOWN: u32 = 0x20;

    #[repr(C)]
    struct KbdLlHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        extra_info: usize,
    }

    #[repr(C)]
    struct Point { x: i32, y: i32 }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        point: Point,
        private: u32,
    }

    type HookProc = Option<unsafe extern "system" fn(i32, usize, isize) -> isize>;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetWindowsHookExW(id_hook: i32, proc: HookProc, module: *mut c_void, thread_id: u32) -> *mut c_void;
        fn UnhookWindowsHookEx(hook: *mut c_void) -> i32;
        fn CallNextHookEx(hook: *mut c_void, code: i32, w_param: usize, l_param: isize) -> isize;
        fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
        fn PeekMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32, remove: u32) -> i32;
        fn PostThreadMessageW(thread_id: u32, message: u32, w_param: usize, l_param: isize) -> i32;
        fn GetAsyncKeyState(key: i32) -> i16;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn GetModuleHandleW(module_name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static ACTIVE: AtomicBool = AtomicBool::new(false);
    static SWITCHER_OPEN: AtomicBool = AtomicBool::new(false);
    static SINGLE_APP_TAB_BLOCKED: AtomicBool = AtomicBool::new(false);
    static ALT_IS_DOWN: AtomicBool = AtomicBool::new(false);
    static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);

    fn emit(action: &str) {
        if let Some(app) = APP.get() {
            let _ = app.emit("deepwork-alt-tab", action.to_string());
        }
    }

    unsafe extern "system" fn keyboard_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        // The hook runs only during a focus session. Keep handling Alt+Tab
        // while Windows displays its Task Switching window too; that window
        // is not one of Deepwork's HWNDs, and filtering it out lets the shell
        // steal focus while the focus monitor repeatedly fights to restore it.
        if code == HC_ACTION && ACTIVE.load(Ordering::Acquire) {
            let key = &*(l_param as *const KbdLlHookStruct);
            let message = w_param as u32;
            let key_down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
            let key_up = message == WM_KEYUP || message == WM_SYSKEYUP;
            let is_alt_key = matches!(key.vk_code, VK_MENU | VK_LMENU | VK_RMENU);

            if is_alt_key && key_down {
                ALT_IS_DOWN.store(true, Ordering::Release);
            }

            // Diagnostic: prove that the low-level hook receives Tab and
            // whether Windows marks the event as occurring with Alt held.
            if key.vk_code == VK_TAB && (key_down || key_up) {
                eprintln!(
                    "[Deepwork HOOK] Tab event: message=0x{message:04X}, key_down={key_down}, flags=0x{:02X}, alt_flag={}",
                    key.flags,
                    (key.flags & LLKHF_ALTDOWN) != 0
                );
            }

            if key.vk_code == VK_TAB
                && key_up
                && SINGLE_APP_TAB_BLOCKED.swap(false, Ordering::AcqRel)
            {
                return 1;
            }

            // Track Alt key transitions as well as LLKHF_ALTDOWN. Some
            // keyboard sequences report the modifier flag on Tab-up but not
            // consistently on Tab-down.
            let alt_is_held = (key.flags & LLKHF_ALTDOWN) != 0
                || ALT_IS_DOWN.load(Ordering::Acquire)
                || (key.vk_code == VK_TAB && message == WM_SYSKEYDOWN)
                || (key.vk_code == VK_TAB
                    && (GetAsyncKeyState(VK_MENU as i32) < 0
                        || GetAsyncKeyState(VK_LMENU as i32) < 0
                        || GetAsyncKeyState(VK_RMENU as i32) < 0));
            let windows_key_is_held = key.vk_code == VK_TAB
                && (GetAsyncKeyState(VK_LWIN) < 0 || GetAsyncKeyState(VK_RWIN) < 0);
            if key_down && key.vk_code == VK_TAB && (alt_is_held || windows_key_is_held) {
                let embedded_count = embedded_windows()
                    .lock()
                    .map(|state| state.windows.len())
                    .unwrap_or(0);
                if embedded_count <= 1 {
                    // With zero or one managed apps there is no workspace
                    // switcher target, so keep Alt+Tab / Win+Tab in-session.
                    SINGLE_APP_TAB_BLOCKED.store(true, Ordering::Release);
                    return 1;
                }

                // Win+Tab remains Windows Task View in multi-app sessions.
                if !alt_is_held {
                    return CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param);
                }

                if SWITCHER_OPEN.swap(true, Ordering::AcqRel) {
                    let shift_down = GetAsyncKeyState(VK_SHIFT) < 0;
                    emit(if shift_down { "previous" } else { "next" });
                } else {
                    eprintln!("[Deepwork] Alt+Tab intercepted; opening workspace switcher");
                    emit("open");
                }
                return 1;
            }

            if SWITCHER_OPEN.load(Ordering::Acquire) {
                if key_up && key.vk_code == VK_TAB {
                    return 1;
                }
                if key_down && key.vk_code == VK_ESCAPE {
                    eprintln!("[Deepwork HOOK] Escape intercepted; cancelling switcher");
                    SWITCHER_OPEN.store(false, Ordering::Release);
                    emit("cancel");
                    return 1;
                }
                if key_up && is_alt_key {
                    eprintln!("[Deepwork HOOK] Alt release intercepted; committing switcher");
                    SWITCHER_OPEN.store(false, Ordering::Release);
                    ALT_IS_DOWN.store(false, Ordering::Release);
                    emit("commit");
                    return 1;
                }
            }

            if is_alt_key && key_up {
                ALT_IS_DOWN.store(false, Ordering::Release);
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    pub fn start(app: AppHandle) -> Result<(), String> {
        eprintln!("[Deepwork HOOK] start() called; active={}", ACTIVE.load(Ordering::Acquire));
        if ACTIVE.load(Ordering::Acquire) {
            eprintln!("[Deepwork HOOK] Hook already active; reusing it");
            return Ok(());
        }
        let _ = APP.set(app);
        SWITCHER_OPEN.store(false, Ordering::Release);
        SINGLE_APP_TAB_BLOCKED.store(false, Ordering::Release);
        ALT_IS_DOWN.store(false, Ordering::Release);
        ACTIVE.store(true, Ordering::Release);

        let (ready_tx, ready_rx) = mpsc::sync_channel::<Result<(), String>>(1);
        thread::Builder::new()
            .name("deepwork-alt-tab-hook".into())
            .spawn(move || unsafe {
                let thread_id = GetCurrentThreadId();
                HOOK_THREAD_ID.store(thread_id, Ordering::Release);

                // Force creation of this thread's message queue before hook setup.
                let mut message: Msg = std::mem::zeroed();
                PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);

                let module = GetModuleHandleW(std::ptr::null());
                let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), module, 0);
                if hook.is_null() {
                    let error = GetLastError();
                    eprintln!("[Deepwork HOOK] SetWindowsHookExW failed; GetLastError={error}");
                    ACTIVE.store(false, Ordering::Release);
                    HOOK_THREAD_ID.store(0, Ordering::Release);
                    let _ = ready_tx.send(Err(format!(
                        "SetWindowsHookExW failed (Windows error {error})."
                    )));
                    return;
                }

                eprintln!("[Deepwork] Low-level keyboard hook installed on thread {thread_id}");
                let _ = ready_tx.send(Ok(()));

                while ACTIVE.load(Ordering::Acquire) {
                    let result = GetMessageW(&mut message, std::ptr::null_mut(), 0, 0);
                    if result <= 0 { break; }
                }

                let _ = UnhookWindowsHookEx(hook);
                SWITCHER_OPEN.store(false, Ordering::Release);
                HOOK_THREAD_ID.store(0, Ordering::Release);
                eprintln!("[Deepwork] Low-level keyboard hook removed");
            })
            .map_err(|error| {
                ACTIVE.store(false, Ordering::Release);
                format!("Could not start keyboard hook thread: {error}")
            })?;

        match ready_rx.recv_timeout(Duration::from_secs(3)) {
            Ok(Ok(())) => Ok(()),
            Ok(Err(error)) => Err(error),
            Err(error) => {
                stop();
                Err(format!("Timed out waiting for keyboard hook installation: {error}"))
            }
        }
    }

    pub fn stop() {
        ACTIVE.store(false, Ordering::Release);
        SWITCHER_OPEN.store(false, Ordering::Release);
        SINGLE_APP_TAB_BLOCKED.store(false, Ordering::Release);
        ALT_IS_DOWN.store(false, Ordering::Release);
        let thread_id = HOOK_THREAD_ID.load(Ordering::Acquire);
        if thread_id != 0 {
            unsafe { let _ = PostThreadMessageW(thread_id, WM_QUIT, 0, 0); }
        }
    }
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn start_alt_tab_hook(app: AppHandle) -> Result<(), String> {
    eprintln!("[Deepwork] Tauri start_alt_tab_hook command received");
    let result = alt_tab_switcher::start(app);
    match &result {
        Ok(()) => eprintln!("[Deepwork] Tauri start_alt_tab_hook returned success"),
        Err(error) => eprintln!("[Deepwork] Tauri start_alt_tab_hook failed: {error}"),
    }
    result
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn stop_alt_tab_hook() {
    alt_tab_switcher::stop();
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
            check_focus_lock_support,
            request_focus_lock_admin,
            prepare_focus_lock,
            get_focus_lock_state,
            backup_applocker_policy,
            create_focus_lock_preview,
            create_focus_lock_rule_preview,
            resolve_focus_lock_targets,
            inspect_focus_lock_executable,
            inspect_applocker_policy,
            find_application_window,
            diagnose_application_window,
            active_embedded_window_is_valid,
            get_deepwork_window_handle,
            embed_application_window,
            register_external_application_window,
            switch_embedded_application,
            focus_deepwork_window,
            focus_embedded_application,
            set_embedded_applications_visible,
            resize_embedded_window,
            position_external_application_window,
            set_embedded_window_cutouts, 
            detach_embedded_window,
            close_embedded_applications,
            start_alt_tab_hook,
            stop_alt_tab_hook,
            preview_applocker_rule,
            open_apps_folder,
            list_applications,
            get_active_window,
            get_active_application,
            get_running_applications,
            select_active_application,
            launch_application,
            focus_application,
            save_history,
            load_history

        ])  
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
