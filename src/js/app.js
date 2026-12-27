// Punto de entrada: navegación, listeners globales e inicialización.
import { invoke, listen } from './tauri.js';
import { state } from './state.js';
import { $, $$, bindModalClose, toast } from './dom.js';
import { refreshAdbStatus, renderConnectView, renderDeviceChip, pollDevices } from './devices.js';
import { onIconLoaded } from './icons.js';
import { loadInventory } from './inventory.js';
import { onProgress } from './actions.js';
import { loadHistory, renderHistory } from './history.js';
import { openSettings } from './settings.js';

export function setView(view) {
  state.view = view;
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === view));
  $('#view-device').classList.toggle('hidden', view !== 'device');
  $('#view-history').classList.toggle('hidden', view !== 'history');
  if (view === 'history') {
    loadHistory().then(renderHistory);
  } else if (!state.activeSerial) {
    renderConnectView();
  }
}

function bindGlobal() {
  bindModalClose();
  $$('.nav-item').forEach((b) => b.addEventListener('click', () => setView(b.dataset.nav)));
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-refresh').addEventListener('click', async () => {
    await refreshAdbStatus();
    await loadHistory();
    await pollDevices(true);
    if (state.view === 'history') renderHistory();
    else if (!state.activeSerial) renderConnectView();
    else {
      await loadInventory();
      toast('Dispositivo actualizado.', 'ok', 2500);
    }
  });
}

async function init() {
  bindGlobal();
  try { await listen('action-progress', onProgress); } catch (e) { /* ignore */ }
  try { await listen('icon-loaded', onIconLoaded); } catch (e) { /* ignore */ }
  try { state.dbInfo = await invoke('get_db_info'); } catch (e) { /* ignore */ }
  await refreshAdbStatus();
  await loadHistory();
  await pollDevices();
  renderConnectView();
  renderDeviceChip();
  setInterval(() => { pollDevices(); }, 2500);
}

// Los módulos se cargan diferidos (type="module"): el DOM ya existe, pero por
// si se usara en otro contexto se mantiene la comprobación.
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
