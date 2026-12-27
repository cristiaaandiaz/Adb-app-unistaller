mod actions;
mod adb;
mod classifier;
mod device;
mod history;
mod icons;
mod packages;
mod state;

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::classifier::Classifier;
use crate::history::HistoryEntry;
use crate::state::AppState;

#[derive(Serialize, Clone)]
struct AdbInfo {
    path: String,
    version: Option<String>,
    ok: bool,
    /// bundled | dev | custom | path
    source: String,
    message: Option<String>,
}

fn adb_info(state: &AppState) -> AdbInfo {
    let exe = state.adb_exe();
    let override_active = state
        .adb_override
        .lock()
        .map(|g| g.is_some())
        .unwrap_or(false);
    let source = if override_active {
        "custom"
    } else if exe.starts_with(&state.resources) {
        "bundled"
    } else if exe.is_absolute() {
        "dev"
    } else {
        "path"
    };
    match adb::version(&exe) {
        Ok(v) => AdbInfo {
            path: exe.display().to_string(),
            version: Some(v),
            ok: true,
            source: source.to_string(),
            message: None,
        },
        Err(e) => AdbInfo {
            path: exe.display().to_string(),
            version: None,
            ok: false,
            source: source.to_string(),
            message: Some(e),
        },
    }
}

#[tauri::command]
fn adb_status(state: State<'_, AppState>) -> AdbInfo {
    adb_info(&state)
}

#[tauri::command]
fn set_adb_path(state: State<'_, AppState>, path: Option<String>) -> Result<AdbInfo, String> {
    let mut settings = state.load_settings();
    match path {
        Some(p) if !p.trim().is_empty() => {
            let pb = PathBuf::from(p.trim());
            if !pb.exists() {
                return Err(format!("No existe el archivo: {}", pb.display()));
            }
            // Valida que sea un adb funcional antes de guardarlo.
            adb::version(&pb).map_err(|e| format!("Ese archivo no parece ser un adb válido: {e}"))?;
            *state
                .adb_override
                .lock()
                .map_err(|_| "Error interno de bloqueo".to_string())? = Some(pb.clone());
            settings.adb_path = Some(pb.display().to_string());
        }
        _ => {
            *state
                .adb_override
                .lock()
                .map_err(|_| "Error interno de bloqueo".to_string())? = None;
            settings.adb_path = None;
        }
    }
    state.save_settings(&settings)?;
    Ok(adb_info(&state))
}

#[tauri::command]
async fn list_devices(state: State<'_, AppState>) -> Result<Vec<adb::Device>, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || adb::list_devices(&st.adb_exe()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pair_device(state: State<'_, AppState>, addr: String, code: String) -> Result<String, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || adb::pair(&st.adb_exe(), addr.trim(), code.trim()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn connect_device(state: State<'_, AppState>, addr: String) -> Result<String, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || adb::connect(&st.adb_exe(), addr.trim()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disconnect_device(state: State<'_, AppState>, addr: String) -> Result<String, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || adb::disconnect(&st.adb_exe(), addr.trim()))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Clone, Serialize)]
struct PackageInfo {
    package: String,
    path: String,
    apk_name: String,
    uid: Option<u32>,
    system: bool,
    disabled: bool,
    running: bool,
    /// removable | warning | disable_only | protected | unknown | user
    level: String,
    name: String,
    category: String,
    note: String,
    /// db | critical | heuristic
    source: String,
    in_db: bool,
    /// uninstall | disable | none
    suggested_action: String,
}

#[derive(Serialize)]
struct Inventory {
    device: device::DeviceInfo,
    packages: Vec<PackageInfo>,
    db_version: String,
    db_entries: usize,
}

fn level_priority(level: &str) -> u8 {
    match level {
        "removable" => 0,
        "warning" => 1,
        "disable_only" => 2,
        "unknown" => 3,
        "user" => 4,
        _ => 5,
    }
}

fn compute_inventory(state: &AppState, serial: &str) -> Result<Inventory, String> {
    let classifier = Classifier::load(&state.db_path())?;
    let info = device::info(state, serial)?;
    let raw = packages::list(state, serial, info.current_user)?;
    let running = packages::running_packages(state, serial);

    let mut list: Vec<PackageInfo> = raw
        .into_iter()
        .map(|r| {
            let c = classifier.classify(&r.package, r.system, &info.brand_key);
            let is_running = running.contains(&r.package);
            let apk_name = r.path.rsplit('/').next().unwrap_or("").to_string();
            PackageInfo {
                uid: r.uid,
                package: r.package,
                path: r.path,
                apk_name,
                system: r.system,
                disabled: r.disabled,
                running: is_running,
                level: c.level,
                name: c.name,
                category: c.category,
                note: c.note,
                source: c.source,
                in_db: c.in_db,
                suggested_action: c.suggested_action,
            }
        })
        .collect();

    list.sort_by(|a, b| {
        let pa = level_priority(&a.level);
        let pb = level_priority(&b.level);
        pa.cmp(&pb)
            .then_with(|| {
                let na = if a.name.is_empty() { &a.package } else { &a.name };
                let nb = if b.name.is_empty() { &b.package } else { &b.name };
                na.to_lowercase()
                    .cmp(&nb.to_lowercase())
            })
            .then_with(|| a.package.cmp(&b.package))
    });

    Ok(Inventory {
        device: info,
        packages: list,
        db_version: classifier.version.clone(),
        db_entries: classifier.total_entries,
    })
}

#[tauri::command]
async fn get_inventory(state: State<'_, AppState>, serial: String) -> Result<Inventory, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || compute_inventory(&st, &serial))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Deserialize, Clone)]
struct ActionRequest {
    package: String,
    action: String,
}

#[derive(Serialize, Clone)]
struct ActionProgress {
    index: usize,
    total: usize,
    package: String,
    action: String,
    ok: bool,
    message: String,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[tauri::command]
async fn run_actions(
    app: AppHandle,
    state: State<'_, AppState>,
    serial: String,
    user: i32,
    force: bool,
    brand_key: String,
    device_name: String,
    requests: Vec<ActionRequest>,
) -> Result<Vec<actions::ActionResult>, String> {
    let st = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<actions::ActionResult>, String> {
        let classifier = Classifier::load(&st.db_path())?;
        let total = requests.len();
        let mut results = Vec::with_capacity(total);
        let mut hist: Vec<HistoryEntry> = Vec::with_capacity(total);
        for (i, req) in requests.iter().enumerate() {
            let res = actions::perform(
                &st,
                &serial,
                user,
                force,
                &brand_key,
                &classifier,
                &req.package,
                &req.action,
            );
            let _ = app.emit(
                "action-progress",
                ActionProgress {
                    index: i + 1,
                    total,
                    package: req.package.clone(),
                    action: req.action.clone(),
                    ok: res.ok,
                    message: res.message.clone(),
                },
            );
            hist.push(HistoryEntry {
                id: 0,
                ts: now_unix(),
                serial: serial.clone(),
                device: device_name.clone(),
                package: req.package.clone(),
                action: req.action.clone(),
                ok: res.ok,
                message: res.message.clone(),
                user,
            });
            results.push(res);
        }
        history::append(&st, hist);
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize, Clone)]
struct IconItem {
    package: String,
    path: String,
}

#[derive(Serialize, Clone)]
struct IconLoaded {
    serial: String,
    index: usize,
    total: usize,
    package: String,
    /// data URL (data:image/png;base64,...) o null si no se pudo obtener el icono.
    icon: Option<String>,
}

/// Extrae (o lee de caché) los iconos de las apps indicadas y emite
/// `icon-loaded` por cada una según van estando listas.
#[tauri::command]
async fn load_icons(
    app: AppHandle,
    state: State<'_, AppState>,
    serial: String,
    items: Vec<IconItem>,
) -> Result<(), String> {
    let st = state.inner().clone();
    let token = st.next_icons_token();
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let total = items.len();
        let paths: Vec<String> = items
            .iter()
            .map(|i| i.path.clone())
            .filter(|p| !p.is_empty())
            .collect();
        let stats = icons::stat_keys(&st, &serial, &paths);
        let mut tmp_counter = 0u32;
        for (i, item) in items.iter().enumerate() {
            if st.icons_token() != token {
                break;
            }
            let icon = icons::cached_or_extract(
                &st,
                &serial,
                &item.package,
                &item.path,
                &stats,
                &mut tmp_counter,
            )
            .unwrap_or(None);
            let data = icon.map(|ic| {
                format!(
                    "data:{};base64,{}",
                    ic.mime,
                    base64::engine::general_purpose::STANDARD.encode(&ic.bytes)
                )
            });
            let _ = app.emit(
                "icon-loaded",
                IconLoaded {
                    serial: serial.clone(),
                    index: i + 1,
                    total,
                    package: item.package.clone(),
                    icon: data,
                },
            );
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_icons(state: State<'_, AppState>) {
    state.cancel_icons();
}

#[tauri::command]
fn clear_icon_cache(state: State<'_, AppState>) -> Result<(), String> {
    icons::clear_cache(&state)
}

#[tauri::command]
fn get_history(state: State<'_, AppState>) -> Vec<HistoryEntry> {
    history::load(&state)
}

#[tauri::command]
fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    history::clear(&state)
}

#[derive(Serialize)]
struct DbInfo {
    version: String,
    updated: String,
    entries: usize,
    brands: Vec<String>,
    /// bundled | user — catálogo incluido en la app o personalizado en datos.
    source: String,
}

#[tauri::command]
fn get_db_info(state: State<'_, AppState>) -> Result<DbInfo, String> {
    let active = state.db_path();
    let c = Classifier::load(&active)?;
    let source = if active == state.user_catalog_path() {
        "user"
    } else {
        "bundled"
    };
    Ok(DbInfo {
        version: c.version.clone(),
        updated: c.updated.clone(),
        entries: c.total_entries,
        brands: c.brands.clone(),
        source: source.to_string(),
    })
}

/// Borra el catálogo personalizado (si existe) para volver al incluido en la app.
#[tauri::command]
fn reset_catalog(state: State<'_, AppState>) -> Result<(), String> {
    let p = state.user_catalog_path();
    if p.exists() {
        std::fs::remove_file(&p)
            .map_err(|e| format!("No se pudo quitar el catálogo personalizado: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn open_data_dir(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.data_dir.clone();
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let resources = app
                .path()
                .resource_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("adb-debloater"));
            let state = AppState::new(resources, data_dir);
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            adb_status,
            set_adb_path,
            list_devices,
            pair_device,
            connect_device,
            disconnect_device,
            get_inventory,
            run_actions,
            load_icons,
            cancel_icons,
            clear_icon_cache,
            get_history,
            clear_history,
            get_db_info,
            reset_catalog,
            open_data_dir
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación Tauri");
}
