//! Historial persistente de acciones (para poder deshacer).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::state::AppState;

static HISTORY_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct HistoryEntry {
    pub id: u64,
    /// Segundos desde epoch (UTC).
    pub ts: u64,
    pub serial: String,
    pub device: String,
    pub package: String,
    pub action: String,
    pub ok: bool,
    pub message: String,
    pub user: i32,
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    HISTORY_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn load(state: &AppState) -> Vec<HistoryEntry> {
    std::fs::read_to_string(state.history_file())
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<HistoryEntry>>(&s).ok())
        .unwrap_or_default()
}

fn save(state: &AppState, entries: &[HistoryEntry]) -> Result<(), String> {
    let _ = std::fs::create_dir_all(&state.data_dir);
    let json = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    std::fs::write(state.history_file(), json).map_err(|e| format!("No se pudo guardar el historial: {e}"))
}

/// Agrega entradas al historial y devuelve el historial completo.
pub fn append(state: &AppState, new_entries: Vec<HistoryEntry>) -> Vec<HistoryEntry> {
    if new_entries.is_empty() {
        return load(state);
    }
    let _g = lock();
    let mut entries = load(state);
    let mut next_id = entries.iter().map(|e| e.id).max().unwrap_or(0) + 1;
    for mut e in new_entries {
        e.id = next_id;
        next_id += 1;
        entries.push(e);
    }
    // Límite razonable de entradas para no crecer sin control.
    if entries.len() > 5000 {
        let excess = entries.len() - 5000;
        entries.drain(0..excess);
    }
    let _ = save(state, &entries);
    entries
}

pub fn clear(state: &AppState) -> Result<(), String> {
    let _g = lock();
    save(state, &[])
}
