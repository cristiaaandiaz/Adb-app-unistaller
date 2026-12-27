// Ventana de ajustes: adb, datos, catálogo de bloatware y acerca de.
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, esc, openModal, closeModal, toast } from './dom.js';
import { refreshAdbStatus } from './devices.js';
import { renderList } from './inventory.js';
import { startIconLoading } from './icons.js';

export async function openSettings() {
  if (!state.dbInfo) {
    try { state.dbInfo = await invoke('get_db_info'); } catch (e) { /* ignore */ }
  }
  const a = state.adb || {};
  const db = state.dbInfo;
  let html = `<div class="modal-head"><h2>⚙ Ajustes</h2><button class="modal-x">✕</button></div><div class="modal-body">
    <section>
      <h3>ADB</h3>
      <p class="muted small">La app incluye su propio adb (platform-tools de Google). Puedes usar otro adb si lo necesitas.</p>
      <div class="kv" style="margin-top:8px">
        <span class="k">Estado</span><span class="v">${a.ok ? '✅ Funcionando' : '❌ ' + esc(a.message || 'No disponible')}</span>
        <span class="k">Versión</span><span class="v">${esc(a.version || '—')}</span>
        <span class="k">Archivo</span><span class="v">${esc(a.path || '—')}</span>
        <span class="k">Origen</span><span class="v">${esc({ bundled: 'Incluido en la app', custom: 'Ruta personalizada', dev: 'Recursos de desarrollo', path: 'adb del sistema (PATH)' }[a.source] || a.source || '—')}</span>
      </div>
      <label class="field-label">Ruta personalizada de adb</label>
      <div class="settings-row"><input id="set-adb-path" class="input" placeholder="C:\\ruta\\a\\adb.exe" value="${a.source === 'custom' ? esc(a.path) : ''}" /><button id="set-adb-save" class="btn btn-secondary">Guardar</button></div>
      <button id="set-adb-reset" class="btn btn-ghost btn-sm" style="margin-top:8px">Usar el adb incluido</button>
    </section>
    <div class="divider"></div>
    <section>
      <h3>Datos e historial</h3>
      <p class="muted small">El historial, los ajustes y la caché de iconos se guardan en la carpeta de datos de la app.</p>
      <div class="row-gap" style="margin-top:8px">
        <button id="set-open-dir" class="btn btn-ghost btn-sm">📂 Abrir carpeta de datos</button>
        <button id="set-clear-icons" class="btn btn-ghost btn-sm" title="Borra los iconos guardados; se volverán a leer de los APK al analizar">🧹 Borrar caché de iconos</button>
      </div>
    </section>
    <div class="divider"></div>
    <section>
      <h3>Catálogo de bloatware</h3>
      <div class="kv" style="margin-top:8px">
        <span class="k">Versión</span><span class="v">${esc(db ? db.version : '—')} (${esc(db ? db.updated : '—')})</span>
        <span class="k">Entradas</span><span class="v">${db ? db.entries : '—'}</span>
        <span class="k">Marcas</span><span class="v">${db ? esc(db.brands.join(', ')) : '—'}</span>
        <span class="k">Origen</span><span class="v">${db ? (db.source === 'user' ? '📄 Catálogo personalizado (carpeta de datos)' : '📦 Incluido en la app') : '—'}</span>
      </div>
      <p class="muted small" style="margin-top:10px">Las apps de sistema que no están en el catálogo aparecen como «Sin catalogar» y puedes gestionarlas manualmente; las apps de terceros aparecen como «Usuario». Los componentes críticos siempre están protegidos.</p>
      <p class="muted small" style="margin-top:6px">Para actualizar el catálogo sin esperar una nueva versión, copia un <code>bloatware.json</code> nuevo en la carpeta de datos de la app (botón «Abrir carpeta de datos»). Se usará en el próximo análisis.</p>
      <div class="row-gap" style="margin-top:8px">
        <button id="set-catalog-reset" class="btn btn-ghost btn-sm" ${db && db.source === 'user' ? '' : 'disabled'} title="Vuelve al catálogo incluido en la app">↩ Usar catálogo incluido</button>
      </div>
    </section>
    <div class="divider"></div>
    <section>
      <h3>Acerca de</h3>
      <p class="muted small">ADB Debloater v0.3.0 · Desinstala y desactiva bloatware sin root mediante ADB. Todo se aplica solo al usuario actual del dispositivo y es reversible desde el Historial.</p>
    </section>
  </div>`;
  openModal(html, { closable: true });
  const root = $('#modal-root');
  root.querySelectorAll('.modal-x').forEach((b) => b.addEventListener('click', closeModal));
  root.addEventListener('click', (ev) => { if (ev.target.classList.contains('modal-backdrop')) closeModal(); }, { once: true });

  $('#set-open-dir').addEventListener('click', async () => {
    try { await invoke('open_data_dir'); } catch (e) { toast(String(e), 'error'); }
  });
  $('#set-clear-icons').addEventListener('click', async () => {
    try {
      await invoke('clear_icon_cache');
      if (state.activeSerial && state.packages.length) {
        state.icons = new Map();
        if ($('#pkg-list')) { renderList(); startIconLoading(true); }
      }
      toast('Caché de iconos borrada. Se volverán a leer de los APK.', 'ok');
    } catch (e) { toast(String(e), 'error', 6000); }
  });
  $('#set-catalog-reset')?.addEventListener('click', async () => {
    try {
      await invoke('reset_catalog');
      state.dbInfo = null;
      toast('Catálogo incluido restaurado. Se aplicará en el próximo análisis.', 'ok');
      openSettings();
    } catch (e) { toast(String(e), 'error', 6000); }
  });
  $('#set-adb-save').addEventListener('click', async () => {
    const path = $('#set-adb-path').value.trim();
    try {
      await invoke('set_adb_path', { path: path || null });
      await refreshAdbStatus();
      toast('Ruta de adb guardada.', 'ok');
      openSettings();
    } catch (e) { toast(String(e), 'error', 6000); }
  });
  $('#set-adb-reset').addEventListener('click', async () => {
    try {
      await invoke('set_adb_path', { path: null });
      await refreshAdbStatus();
      toast('Usando el adb incluido en la app.', 'ok');
      openSettings();
    } catch (e) { toast(String(e), 'error', 6000); }
  });
}
