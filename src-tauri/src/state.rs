//! Estado global de la aplicación: rutas, adb, ajustes e historial.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::adb::{self, CmdOutput};

#[derive(Clone, Serialize, Deserialize, Default)]
pub struct Settings {
    #[serde(default)]
    pub adb_path: Option<String>,
}

#[derive(Clone)]
pub struct AppState {
    pub resources: PathBuf,
    pub data_dir: PathBuf,
    pub adb_override: Arc<Mutex<Option<PathBuf>>>,
    /// Token de la carga de iconos en curso: al empezar otra, la anterior se detiene.
    pub icons_token: Arc<AtomicU64>,
}

impl AppState {
    pub fn new(resources: PathBuf, data_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&data_dir);
        let state = Self {
            resources,
            data_dir,
            adb_override: Arc::new(Mutex::new(None)),
            icons_token: Arc::new(AtomicU64::new(0)),
        };
        let settings = state.load_settings();
        if let Some(p) = settings.adb_path {
            let candidate = PathBuf::from(p);
            if candidate.exists() {
                if let Ok(mut guard) = state.adb_override.lock() {
                    *guard = Some(candidate);
                }
            }
        }
        state
    }

    /// Ruta del ejecutable adb a usar: override del usuario -> adb empaquetado
    /// -> carpeta de recursos en desarrollo -> adb del PATH.
    pub fn adb_exe(&self) -> PathBuf {
        if let Ok(guard) = self.adb_override.lock() {
            if let Some(p) = guard.as_ref() {
                if p.exists() {
                    return p.clone();
                }
            }
        }
        let names: &[&str] = if cfg!(windows) {
            &["adb.exe"]
        } else {
            &["adb", "adb.exe"]
        };
        for name in names {
            let bundled = self.resources.join("adb").join(name);
            if bundled.exists() {
                return bundled;
            }
        }
        #[cfg(debug_assertions)]
        {
            for name in names {
                let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("resources")
                    .join("adb")
                    .join(name);
                if dev.exists() {
                    return dev;
                }
            }
        }
        PathBuf::from(if cfg!(windows) { "adb.exe" } else { "adb" })
    }

    /// Catálogo personalizado del usuario (opcional): si existe en la carpeta de
    /// datos, se usa en lugar del incluido en la app. Permite actualizar el
    /// catálogo sin esperar una nueva versión.
    pub fn user_catalog_path(&self) -> PathBuf {
        self.data_dir.join("bloatware.json")
    }

    /// Ruta del catálogo activo: el del usuario si existe, si no el incluido.
    pub fn db_path(&self) -> PathBuf {
        let user = self.user_catalog_path();
        if user.exists() {
            return user;
        }
        let p = self.resources.join("bloatware.json");
        if p.exists() {
            return p;
        }
        #[cfg(debug_assertions)]
        {
            let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("bloatware.json");
            if dev.exists() {
                return dev;
            }
        }
        p
    }

    pub fn settings_file(&self) -> PathBuf {
        self.data_dir.join("settings.json")
    }

    pub fn history_file(&self) -> PathBuf {
        self.data_dir.join("history.json")
    }

    pub fn load_settings(&self) -> Settings {
        std::fs::read_to_string(self.settings_file())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<(), String> {
        let _ = std::fs::create_dir_all(&self.data_dir);
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        std::fs::write(self.settings_file(), json).map_err(|e| format!("No se pudo guardar ajustes: {e}"))
    }

    pub fn shell(&self, serial: &str, cmd: &str, timeout_secs: u64) -> Result<CmdOutput, String> {
        adb::shell(&self.adb_exe(), serial, cmd, Duration::from_secs(timeout_secs))
    }

    /// Empieza una nueva generación de carga de iconos y devuelve su token.
    pub fn next_icons_token(&self) -> u64 {
        self.icons_token.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn icons_token(&self) -> u64 {
        self.icons_token.load(Ordering::SeqCst)
    }

    pub fn cancel_icons(&self) {
        self.icons_token.fetch_add(1, Ordering::SeqCst);
    }
}
