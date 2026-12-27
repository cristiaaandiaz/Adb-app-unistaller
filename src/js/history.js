// Historial de acciones pasadas y restauración.
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, esc, toast } from './dom.js';
import { confirmPlan, executePlan } from './actions.js';

export async function loadHistory() {
  try {
    state.history = await invoke('get_history');
  } catch (e) {
    state.history = [];
  }
  const badge = $('#nav-hist-badge');
  if (badge) {
    if (state.history.length) { badge.textContent = state.history.length; badge.classList.remove('hidden'); }
    else badge.classList.add('hidden');
  }
  if (state.view === 'history') renderHistory();
}

function actionMeta(action) {
  switch (action) {
    case 'uninstall': return { icon: '🗑', label: 'Desinstalar' };
    case 'disable': return { icon: '⏸', label: 'Desactivar' };
    case 'enable': return { icon: '▶', label: 'Reactivar' };
    case 'restore': return { icon: '♻', label: 'Restaurar' };
    default: return { icon: '•', label: action };
  }
}

export function renderHistory() {
  const el = $('#view-history');
  const entries = [...state.history].reverse();
  const rows = entries.map((e) => {
    const m = actionMeta(e.action);
    const known = state.packages.find((p) => p.package === e.package);
    const name = known && known.name ? known.name : '';
    const when = new Date(e.ts * 1000).toLocaleString('es');
    const canRestore = e.ok && (e.action === 'uninstall' || e.action === 'disable');
    const sameDevice = e.serial === state.activeSerial && !!state.info;
    let actionBtn = '';
    if (canRestore) {
      actionBtn = sameDevice
        ? `<button class="btn btn-secondary btn-sm" data-restore="${e.id}">${e.action === 'uninstall' ? '♻ Restaurar' : '▶ Reactivar'}</button>`
        : `<button class="btn btn-ghost btn-sm" disabled title="Conecta y analiza el dispositivo ${esc(e.device || e.serial)} para restaurar esta app">Restaurar</button>`;
    }
    return `<div class="hist-row ${e.ok ? '' : 'fail'}">
      <div class="h-ico">${m.icon}</div>
      <div class="h-main">
        <div class="h-title"><span class="badge ${e.ok ? 'lvl-removable' : 'lvl-protected'}">${e.ok ? '✓ ' + m.label : '✗ ' + m.label + ' falló'}</span><span class="pkg-name">${esc(name || e.package)}</span>${name ? `<span class="pkg-id">${esc(e.package)}</span>` : ''}</div>
        <div class="h-sub">${esc(e.message || '')}${e.ok ? '' : ''} · ${esc(e.device || e.serial)} · usuario ID ${e.user}</div>
      </div>
      <div class="h-time">${esc(when)}</div>
      ${actionBtn}
    </div>`;
  }).join('');

  el.innerHTML = `
  <div class="history-head">
    <div>
      <h1>Historial</h1>
      <p class="muted small">Todo lo desinstalado o desactivado queda aquí para restaurarlo con un clic mientras el dispositivo esté conectado y analizado.</p>
    </div>
    <div class="actions">
      <button class="btn btn-ghost" id="hist-open-dir">📂 Abrir carpeta de datos</button>
      <button class="btn btn-danger" id="hist-clear" ${state.history.length ? '' : 'disabled'}>Vaciar historial</button>
    </div>
  </div>
  ${state.history.length ? `<div class="hist-list">${rows}</div>` : `<div class="empty-box">Todavía no hay acciones registradas.<br>Cuando desinstales o desactives apps aparecerán aquí.</div>`}`;

  $('#hist-open-dir')?.addEventListener('click', async () => {
    try { await invoke('open_data_dir'); } catch (e) { toast(String(e), 'error'); }
  });
  $('#hist-clear')?.addEventListener('click', async () => {
    if (!confirm('¿Vaciar todo el historial? Esta acción no restaura nada; solo borra el registro.')) return;
    try { await invoke('clear_history'); await loadHistory(); toast('Historial vaciado.', 'ok'); }
    catch (e) { toast(String(e), 'error'); }
  });
  $('#view-history').querySelector('.hist-list')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-restore]');
    if (btn) restoreEntry(Number(btn.dataset.restore));
  });
}

export async function restoreEntry(id) {
  if (state.busy) { toast('Espera a que termine la operación en curso.', 'warn'); return; }
  const e = state.history.find((x) => x.id === id);
  if (!e || !state.info) return;
  if (e.serial !== state.activeSerial) {
    toast(`Conecta y analiza el dispositivo «${e.device || e.serial}» para restaurar esta app.`, 'warn', 6000);
    return;
  }
  const action = e.action === 'uninstall' ? 'restore' : 'enable';
  const plan = {
    requests: [{ package: e.package, action, name: e.package, level: 'removable' }],
    force: true,
    skipped: [],
    user: e.user,
  };
  const ok = await confirmPlan(plan, action === 'restore' ? 'Confirmar restauración' : 'Confirmar reactivación');
  if (!ok) return;
  await executePlan(plan);
}
