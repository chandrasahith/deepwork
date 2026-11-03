use std::sync::Mutex;
use std::sync::OnceLock;
use std::process::Command;
use serde::Serialize;
use tauri::Manager;
use std::fs;
use std::path::PathBuf;

use windows::Win32::Foundation::LPARAM;

use windows::Win32::System::ProcessStatus::EnumProcesses;

use windows::Win32::System::Threading::{
    OpenProcess,
    QueryFullProcessImageNameW,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows,
    GetForegroundWindow,
    GetWindowTextW,
    GetWindowThreadProcessId,
    IsWindowVisible,
    SetParent,
    SetWindowLongPtrW,
    SetWindowPos,
    GetWindowLongPtrW,
    GWL_STYLE,
    WS_CHILD,
    WS_POPUP,
    SWP_FRAMECHANGED,
    SWP_NOACTIVATE,
    SWP_NOZORDER,
    ShowWindow,
    IsWindow,
    SW_HIDE,
    SW_SHOW,
};
use std::collections::HashMap;

struct EmbeddedWindowState {
    hwnd: isize,
    original_parent: isize,
    original_style: isize,
    original_rect: windows::Win32::Foundation::RECT,
}

struct EmbeddedWindows {
    windows: HashMap<String, EmbeddedWindowState>,
    active_application: Option<String>,
}

static EMBEDDED_WINDOWS: OnceLock<Mutex<EmbeddedWindows>> =
    OnceLock::new();

fn embedded_windows() -> &'static Mutex<EmbeddedWindows> {
    EMBEDDED_WINDOWS.get_or_init(|| {
        Mutex::new(EmbeddedWindows {
            windows: HashMap::new(),
            active_application: None,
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
fn launch_application(app_name: String) -> Result<(), String> {
    let app_name = app_name.trim().to_string();

    if app_name.is_empty() {
        return Err("Application name cannot be empty.".to_string());
    }

    // Reuse an existing application window when possible.
    if focus_application(app_name.clone()).is_ok() {
        return Ok(());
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

    Ok(())
}
#[cfg(target_os = "windows")]
#[tauri::command]
fn find_application_window(
    process_name: String,
) -> Result<Option<isize>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, IsWindowVisible,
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
        titled_window: Option<isize>,
        fallback_window: Option<isize>,
    }

    unsafe extern "system" fn enum_window(
        hwnd: HWND,
        lparam: LPARAM,
    ) -> BOOL {
        let data = unsafe {
            &mut *(lparam.0 as *mut SearchData)
        };

        if !unsafe { IsWindowVisible(hwnd).as_bool() } {
            return BOOL(1);
        }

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

        if data.fallback_window.is_none() {
            data.fallback_window = Some(hwnd.0 as isize);
        }

        let title_length = unsafe {
            GetWindowTextLengthW(hwnd)
        };

        if title_length > 0 {
            data.titled_window = Some(hwnd.0 as isize);

            // Continue enumeration to prefer the last
            // matching titled window.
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
        process_name: expected_exe,
        titled_window: None,
        fallback_window: None,
    };

    unsafe {
        EnumWindows(
            Some(enum_window),
            LPARAM(&mut data as *mut SearchData as isize),
        )
    }
    .map_err(|error| format!("EnumWindows failed: {error:?}"))?;

    Ok(data.titled_window.or(data.fallback_window))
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
) -> Result<String, String> {
    println!("[EMBED DEBUG] Tauri embed command called");
    let parent_hwnd = app
        .hwnd()
        .map_err(|error| error.to_string())?
        .0 as isize;

    tauri::async_runtime::spawn_blocking(move || {
        embed_application_window_blocking(parent_hwnd, process_name)
    })
    .await
    .map_err(|error| format!("Embedding task failed: {error}"))?
}
#[cfg(target_os = "windows")]
fn embed_application_window_blocking(
    parent_hwnd: isize,
    process_name: String,
) -> Result<String, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetParent, GetWindowLongPtrW, GetWindowRect, IsWindow,
        SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_STYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER,
        SW_HIDE, SW_SHOW, WS_CHILD, WS_POPUP,
    };

    let key = process_name.rsplit(['\\', '/']).next().unwrap_or(&process_name).to_lowercase();
    let child_hwnd = {
        let mut found = None;
        let mut last_error = None;
        for attempt in 1..=30 {
            match find_application_window(process_name.clone()) {
                Ok(Some(hwnd)) => { found = Some(hwnd); break; }
                Ok(None) => {}
                Err(error) => last_error = Some(error),
            }
            if attempt < 30 { std::thread::sleep(std::time::Duration::from_millis(400)); }
        }
        found.ok_or_else(|| format!(
            "Application window not found for '{}'.{}",
            process_name,
            last_error.map(|e| format!(" Last search error: {e}")).unwrap_or_default()
        ))?
    };

    let child = HWND(child_hwnd as *mut std::ffi::c_void);
    let parent = HWND(parent_hwnd as *mut std::ffi::c_void);
    let mut state = embedded_windows().lock().map_err(|e| e.to_string())?;

    if !unsafe { IsWindow(Some(child)).as_bool() } || !unsafe { IsWindow(Some(parent)).as_bool() } {
        return Err("The application or Deepwork window no longer exists".into());
    }

    if state.windows.contains_key(&key) {
        for (existing_key, embedded) in &state.windows {
            let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);
            unsafe { let _ = ShowWindow(hwnd, if existing_key == &key { SW_SHOW } else { SW_HIDE }); }
        }
        state.active_application = Some(key);
        return Ok("Application window activated".into());
    }

    let (original_parent, original_style, original_rect) = unsafe {
        let old_parent = GetParent(child).map(|h| h.0 as isize).unwrap_or(0);
        let style = GetWindowLongPtrW(child, GWL_STYLE);
        let mut rect = windows::Win32::Foundation::RECT::default();
        GetWindowRect(child, &mut rect).map_err(|e| format!("Could not read original application bounds: {e}"))?;
        (old_parent, style, rect)
    };

    unsafe {
        let child_style = (original_style & !(WS_POPUP.0 as isize)) | (WS_CHILD.0 as isize);
        SetWindowLongPtrW(child, GWL_STYLE, child_style);
        if let Err(error) = SetParent(child, Some(parent)) {
            SetWindowLongPtrW(child, GWL_STYLE, original_style);
            return Err(format!("Failed to attach application window: {error}"));
        }
        // Keep native child ordering unchanged. React supplies the final
        // workspace-relative bounds immediately after this command returns.
        if let Err(error) = SetWindowPos(child, None, 0, 0, 1, 1,
            SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOZORDER) {
            let old = if original_parent == 0 { None } else { Some(HWND(original_parent as *mut std::ffi::c_void)) };
            let _ = SetParent(child, old);
            SetWindowLongPtrW(child, GWL_STYLE, original_style);
            return Err(format!("Failed to initialize embedded window: {error}"));
        }
        let _ = ShowWindow(child, SW_SHOW);
    }

    for (existing_key, embedded) in &state.windows {
        if existing_key != &key {
            let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);
            unsafe { let _ = ShowWindow(hwnd, SW_HIDE); }
        }
    }

    state.windows.insert(key.clone(), EmbeddedWindowState {
        hwnd: child_hwnd, original_parent, original_style, original_rect,
    });
    state.active_application = Some(key);
    Ok(format!("Embedded {process_name}"))
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn switch_embedded_application(
    process_name: String,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, ShowWindow, SW_HIDE, SW_SHOW,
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
            if existing_key == &key {
                let _ = ShowWindow(hwnd, SW_SHOW);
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
fn detach_embedded_window() -> Result<String, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_STYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER, SW_SHOW,
    };
    let mut state = embedded_windows().lock().map_err(|e| e.to_string())?;
    if state.windows.is_empty() { return Ok("No application windows to restore".into()); }

    let mut errors = Vec::new();
    for (name, embedded) in state.windows.iter() {
        let child = HWND(embedded.hwnd as *mut std::ffi::c_void);
        unsafe {
            if !IsWindow(Some(child)).as_bool() { continue; }
            let original_parent = if embedded.original_parent == 0 { None } else {
                Some(HWND(embedded.original_parent as *mut std::ffi::c_void))
            };
            if let Err(e) = SetParent(child, original_parent) {
                errors.push(format!("{name}: restore parent failed: {e}"));
                continue;
            }
            SetWindowLongPtrW(child, GWL_STYLE, embedded.original_style);
            let r = embedded.original_rect;
            if let Err(e) = SetWindowPos(child, None, r.left, r.top,
                r.right - r.left, r.bottom - r.top,
                SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOZORDER) {
                errors.push(format!("{name}: restore bounds failed: {e}"));
            }
            let _ = ShowWindow(child, SW_SHOW);
        }
    }
    state.windows.clear();
    state.active_application = None;
    if errors.is_empty() { Ok("All application windows restored".into()) }
    else { Err(errors.join("; ")) }
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn resize_embedded_window(
    x: i32, y: i32, width: i32, height: i32,
) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, SetWindowPos, ShowWindow, SWP_NOACTIVATE, SWP_NOZORDER, SW_SHOW,
    };
    if width <= 0 || height <= 0 { return Err("Window width and height must be positive".into()); }
    let state = embedded_windows().lock().map_err(|e| e.to_string())?;
    let active_key = state.active_application.as_ref().ok_or("No application window is active")?;
    let embedded = state.windows.get(active_key).ok_or("The active application window was not found")?;
    let hwnd = HWND(embedded.hwnd as *mut std::ffi::c_void);
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() { return Err("The embedded application window no longer exists".into()); }
        SetWindowPos(hwnd, None, x, y, width, height,
            SWP_NOACTIVATE | SWP_NOZORDER)
            .map_err(|e| format!("Failed to resize embedded application: {e}"))?;
        let _ = ShowWindow(hwnd, SW_SHOW);
    }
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
            get_deepwork_window_handle,
            embed_application_window,
            switch_embedded_application,
            resize_embedded_window,
            detach_embedded_window,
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