// Acceso a la API global de Tauri (withGlobalTauri en tauri.conf.json).
export const { invoke } = window.__TAURI__.core;
export const { listen } = window.__TAURI__.event;
