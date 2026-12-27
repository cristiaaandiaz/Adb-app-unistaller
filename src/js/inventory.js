// Inventario de apps del dispositivo: filtros, lista, selección y esqueleto.
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, $$, esc, toast } from './dom.js';
import { BRAND_LABELS, LEVELS, STAT_DEFS } from './constants.js';
import { fallbackIconHtml, iconHtml, startIconLoading, stopIconLoading } from './icons.js';
import { renderDeviceChip } from './devices.js';
import { runPlan } from './actions.js';
import { setView } from './app.js';

export function renderLoading(text = 'Leyendo las apps del dispositivo…') {
  const el = $('#view-device');
  if (!el) return;
  el.innerHTML = `<div class="loading-box"><div class="spinner"></div><div>${esc(text)}</div><div class="muted small">Puede tardar unos segundos en teléfonos con muchas apps.</div></div>`;
}

export function renderDeviceError(message) {
  const el = $('#view-device');
  el.innerHTML = `<div class="card"><div class="error-box">
    <b>No se pudo analizar el dispositivo</b>
    <div>${esc(message)}</div>
    <div class="row-gap">
      <button class="btn btn-primary" id="err-retry">Reintentar</button>
      <button class="btn btn-ghost" id="err-back">Elegir otro dispositivo</button>
    </div>
  </div></div>`;
  $('#err-retry').addEventListener('click', () => loadInventory());
  $('#err-back').addEventListener('click', () => {
    stopIconLoading();
    state.activeSerial = null; state.info = null; state.packages = [];
    setView('device');
  });
}

export async function selectDevice(serial) {
  stopIconLoading();
  state.activeSerial = serial;
  state.info = null;
  state.packages = [];
  state.selected.clear();
  state.filter = { level: 'recommended', search: '', category: '', runningOnly: false };
  setView('device');
  await loadInventory();
}

export async function loadInventory() {
  if (!state.activeSerial) return;
  const prevFilter = { ...state.filter };
  const hadView = !!$('#pkg-list');
  if (hadView) {
    const list = $('#pkg-list');
    if (list) list.innerHTML = `<div class="loading-box"><div class="spinner"></div><div>Actualizando…</div></div>`;
  } else {
    renderLoading();
  }
  try {
    const inv = await invoke('get_inventory', { serial: state.activeSerial });
    state.info = inv.device;
    state.packages = inv.packages;
    state.selected.clear();
    state.icons = new Map();
    state.iconsPending.clear();
    state.filter = { ...prevFilter };
    renderDeviceSkeleton();
    renderAll();
  } catch (e) {
    renderDeviceError(String(e));
  }
  renderDeviceChip();
}

function renderDeviceSkeleton() {
  const info = state.info;
  const el = $('#view-device');
  const model = info.marketing_name || info.model || info.serial;
  const chips = [];
  chips.push(`<span class="chip">${esc(BRAND_LABELS[info.brand_key] || info.manufacturer || 'Android')}</span>`);
  if (info.is_hyperos) chips.push('<span class="chip chip-green">HyperOS</span>');
  else if (info.is_miui) chips.push('<span class="chip chip-green">MIUI</span>');
  if (info.is_oneui) chips.push('<span class="chip chip-green">One UI</span>');
  if (info.is_coloros) chips.push('<span class="chip chip-green">ColorOS / OxygenOS</span>');
  if (info.is_emui) chips.push('<span class="chip chip-green">EMUI</span>');
  if (info.is_originos) chips.push('<span class="chip chip-green">Funtouch OS / OriginOS</span>');
  if (info.is_wireless) chips.push('<span class="chip">ADB inalámbrico</span>');
  if (info.sdk && info.sdk < 24) chips.push('<span class="chip chip-amber">Android antiguo: puede fallar la restauración</span>');

  const curUser = (info.users || []).find((u) => u.id === info.current_user);
  const userTxt = `usuario «${esc(curUser ? curUser.name : 'Principal')}» (ID ${info.current_user})`;
  const profilesTxt = (info.users || []).length > 1
    ? ` · este dispositivo tiene ${info.users.length} perfiles; las acciones se aplican solo al usuario actual`
    : '';

  el.innerHTML = `
  <div class="device-view">
    <section class="card device-card">
      <div class="device-avatar">📱</div>
      <div class="device-main">
        <h1>${esc(model)}</h1>
        <div class="device-sub">${esc(info.manufacturer || info.brand)} · Android ${esc(info.android_version || '?')} (API ${esc(info.sdk)}) · ${esc(info.abi)} · serie ${esc(info.serial)}</div>
        <div class="chip-row">${chips.join('')}</div>
        <div class="muted small">Apps instaladas para ${userTxt}${profilesTxt}.</div>
      </div>
      <div class="device-actions"><button id="btn-reload-inv" class="btn btn-ghost">↻ Reanalizar</button></div>
    </section>
    <div id="stats-row" class="stats-row"></div>
    <div class="toolbar">
      <input id="search" class="input search" placeholder="Buscar por nombre, paquete, categoría o nota…" autocomplete="off" value="${esc(state.filter.search)}" />
      <select id="category" class="input"></select>
      <label class="check-label"><input type="checkbox" id="running-only" ${state.filter.runningOnly ? 'checked' : ''} /> Solo en segundo plano</label>
      <button id="btn-select-recommended" class="btn btn-ghost btn-sm" title="Selecciona todas las apps marcadas como 🟢 Removible">✓ Seleccionar recomendadas</button>
      <span id="icons-indicator" class="icons-indicator hidden" title="Los iconos se leen del propio APK en el teléfono y se guardan en caché"></span>
    </div>
    <div id="pkg-list" class="pkg-list"></div>
    <div id="selection-bar" class="selection-bar hidden"></div>
  </div>`;

  $('#btn-reload-inv')?.addEventListener('click', () => loadInventory());
  $('#search')?.addEventListener('input', (ev) => { state.filter.search = ev.target.value; renderList(); });
  $('#category')?.addEventListener('change', (ev) => { state.filter.category = ev.target.value; renderList(); });
  $('#running-only')?.addEventListener('change', (ev) => { state.filter.runningOnly = ev.target.checked; renderList(); });
  $('#btn-select-recommended')?.addEventListener('click', selectRecommended);
  $('#stats-row')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-filter]');
    if (!btn) return;
    state.filter.level = btn.dataset.filter;
    renderStats();
    renderList();
  });

  const list = $('#pkg-list');
  list.addEventListener('click', (ev) => {
    if (ev.target.matches('input[type=checkbox]')) return;
    const row = ev.target.closest('.pkg-row');
    if (!row || row.classList.contains('locked')) return;
    toggleSelect(row.dataset.pkg);
  });
  list.addEventListener('change', (ev) => {
    if (ev.target.matches('input[type=checkbox][data-pkg]')) toggleSelect(ev.target.dataset.pkg, ev.target.checked);
  });
  list.addEventListener('error', (ev) => {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG' || !img.classList.contains('pkg-icon')) return;
    const row = img.closest('.pkg-row');
    const p = row && state.packages.find((x) => x.package === row.dataset.pkg);
    if (!p) { img.remove(); return; }
    const holder = document.createElement('span');
    holder.innerHTML = fallbackIconHtml(p, p.name || p.package);
    img.replaceWith(holder.firstElementChild);
  }, true);

  const bar = $('#selection-bar');
  bar.addEventListener('click', (ev) => {
    if (ev.target.closest('#btn-clear-sel')) { clearSelection(); return; }
    if (ev.target.closest('#btn-disable-sel')) { runPlan('disable'); return; }
    if (ev.target.closest('#btn-recommended-sel')) { runPlan('recommended'); return; }
  });
}

export function renderAll() {
  renderStats();
  renderCategories();
  renderList();
  renderSelectionBar();
}

function renderStats() {
  const row = $('#stats-row');
  if (!row) return;
  const counts = STAT_DEFS.map((d) => ({ ...d, count: state.packages.filter(d.match).length }));
  row.innerHTML = counts.map((d) =>
    `<button class="stat ${state.filter.level === d.key ? 'active' : ''}" data-filter="${d.key}"><span class="s-ico">${d.icon}</span>${esc(d.label)} <b>${d.count}</b></button>`
  ).join('');
}

function renderCategories() {
  const sel = $('#category');
  if (!sel) return;
  const cats = [...new Set(state.packages.map((p) => p.category || 'Sin categoría'))].sort((a, b) => a.localeCompare(b, 'es'));
  if (state.filter.category && !cats.includes(state.filter.category)) state.filter.category = '';
  sel.innerHTML = `<option value="">Todas las categorías</option>` + cats.map((c) => `<option value="${esc(c)}" ${c === state.filter.category ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

function levelPass(p) {
  const lv = state.filter.level;
  if (lv === 'recommended') return ['removable', 'warning', 'disable_only'].includes(p.level);
  if (lv === 'all') return true;
  return p.level === lv;
}

export function filteredPackages() {
  const f = state.filter;
  const q = f.search.trim().toLowerCase();
  return state.packages.filter((p) => {
    if (!levelPass(p)) return false;
    if (f.category && p.category !== f.category) return false;
    if (f.runningOnly && !p.running) return false;
    if (q) {
      const hay = `${p.package} ${p.name} ${p.category} ${p.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function rowHtml(p) {
  const lv = LEVELS[p.level] || LEVELS.unknown;
  const locked = p.level === 'protected';
  const sel = state.selected.has(p.package);
  const name = p.name || p.package;
  const meta = [];
  meta.push(`<span class="meta-pill">${esc(p.category || 'Sin categoría')}</span>`);
  meta.push(`<span class="meta-pill">${p.system ? 'sistema' : 'usuario'}</span>`);
  meta.push(p.disabled ? `<span class="meta-pill off">Desactivada</span>` : `<span class="meta-pill on">Activa</span>`);
  if (p.running) meta.push(`<span class="meta-pill run">● en segundo plano</span>`);
  if (p.source === 'db') meta.push(`<span class="meta-pill">catálogo</span>`);
  return `<div class="pkg-row lvl-${p.level}${sel ? ' selected' : ''}${locked ? ' locked' : ''}" data-pkg="${esc(p.package)}">
    ${locked
      ? `<span class="lock-ico" title="Protegida: no se puede seleccionar">🔒</span>`
      : `<input type="checkbox" data-pkg="${esc(p.package)}" ${sel ? 'checked' : ''} />`}
    <span class="pkg-icon-slot">${iconHtml(p)}</span>
    <div class="pkg-main">
      <div class="pkg-title">
        <span class="badge lvl-${p.level}">${lv.icon} ${lv.label}</span>
        <span class="pkg-name">${esc(name)}</span>
        ${p.name ? `<span class="pkg-id">${esc(p.package)}</span>` : ''}
      </div>
      ${p.note ? `<div class="pkg-note">${esc(p.note)}</div>` : ''}
      <div class="pkg-meta">${meta.join('')}</div>
    </div>
  </div>`;
}

export function renderList() {
  const el = $('#pkg-list');
  if (!el) return;
  const list = filteredPackages();
  if (!list.length) {
    el.innerHTML = `<div class="empty-box">No hay apps que coincidan con este filtro.<br>Prueba con otra categoría, limpia la búsqueda o cambia de pestaña arriba.</div>`;
    startIconLoading();
    return;
  }
  const MAX = 500;
  const shown = list.slice(0, MAX);
  el.innerHTML = shown.map(rowHtml).join('') +
    (list.length > MAX ? `<div class="list-more">Mostrando ${MAX} de ${list.length} apps. Afina la búsqueda o el filtro para ver el resto.</div>` : '');
  startIconLoading();
}

function toggleSelect(pkg, value) {
  const p = state.packages.find((x) => x.package === pkg);
  if (!p || p.level === 'protected') return;
  const next = value === undefined ? !state.selected.has(pkg) : !!value;
  if (next) state.selected.add(pkg); else state.selected.delete(pkg);
  const row = $(`.pkg-row[data-pkg="${CSS.escape(pkg)}"]`);
  if (row) {
    row.classList.toggle('selected', next);
    const cb = $('input[type=checkbox]', row);
    if (cb) cb.checked = next;
  }
  renderSelectionBar();
}

function clearSelection() {
  state.selected.clear();
  $$('#pkg-list .pkg-row.selected').forEach((r) => {
    r.classList.remove('selected');
    const cb = $('input[type=checkbox]', r);
    if (cb) cb.checked = false;
  });
  renderSelectionBar();
}

function selectRecommended() {
  const targets = state.packages.filter((p) => p.level === 'removable');
  if (!targets.length) { toast('No hay apps marcadas como 🟢 Removible en este dispositivo.', 'warn'); return; }
  targets.forEach((p) => state.selected.add(p.package));
  renderList();
  renderSelectionBar();
  toast(`${targets.length} apps recomendadas seleccionadas. Revisa la lista y pulsa «Aplicar recomendada».`, 'ok', 5000);
}

function renderSelectionBar() {
  const bar = $('#selection-bar');
  if (!bar) return;
  const n = state.selected.size;
  bar.classList.toggle('hidden', n === 0);
  if (!n) { bar.innerHTML = ''; return; }
  const sel = [...state.selected].map((pkg) => state.packages.find((p) => p.package === pkg)).filter(Boolean);
  const byLevel = {};
  sel.forEach((p) => { byLevel[p.level] = (byLevel[p.level] || 0) + 1; });
  const chips = Object.entries(byLevel).map(([lv, c]) => `<span class="badge lvl-${lv}">${LEVELS[lv].icon} ${c}</span>`).join('');
  const onlyDisable = sel.every((p) => p.level === 'disable_only');
  bar.innerHTML = `<div class="sel-info"><b>${n}</b> seleccionada${n === 1 ? '' : 's'} ${chips}</div>
    <div class="sel-actions">
      <button class="btn btn-ghost btn-sm" id="btn-clear-sel">Vaciar</button>
      <button class="btn btn-secondary" id="btn-disable-sel">⏸ Desactivar (${n})</button>
      <button class="btn btn-primary" id="btn-recommended-sel" title="${onlyDisable ? 'Las seleccionadas solo se pueden desactivar' : 'Desinstala las removibles y desactiva las de «solo desactivar»'}">${onlyDisable ? '⏸ Aplicar recomendada' : '🗑 Aplicar recomendada'} (${n})</button>
    </div>`;
}
