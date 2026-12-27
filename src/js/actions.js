// Planes de acciones (desinstalar/desactivar), confirmación y ejecución.
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, esc, openModal, closeModal, toast } from './dom.js';
import { LEVELS } from './constants.js';
import { loadInventory } from './inventory.js';
import { loadHistory } from './history.js';
import { setView } from './app.js';

function buildPlan(mode) {
  const items = [...state.selected].map((pkg) => state.packages.find((p) => p.package === pkg)).filter(Boolean);
  const requests = [];
  const skipped = [];
  for (const p of items) {
    if (p.level === 'protected') { skipped.push({ p, reason: 'Componente crítico protegido' }); continue; }
    let action;
    if (mode === 'disable') {
      action = 'disable';
    } else if (mode === 'uninstall') {
      if (p.level === 'disable_only') { skipped.push({ p, reason: 'Marcada como «solo desactivar»' }); continue; }
      action = 'uninstall';
    } else {
      action = (p.level === 'disable_only' || p.suggested_action === 'disable') ? 'disable' : 'uninstall';
    }
    requests.push({ package: p.package, action, name: p.name || p.package, level: p.level });
  }
  const force = requests.some((r) => r.level !== 'removable');
  return { requests, force, skipped };
}

function planItemHtml(r) {
  const lv = LEVELS[r.level] || LEVELS.unknown;
  return `<div class="plan-item"><span class="badge lvl-${r.level}">${lv.icon} ${lv.label}</span><span class="pi-name">${esc(r.name)}</span><span class="pi-pkg">${esc(r.package)}</span></div>`;
}

function planListHtml(arr) {
  const MAX = 120;
  return `<div class="plan-list">${arr.slice(0, MAX).map(planItemHtml).join('')}${arr.length > MAX ? `<div class="muted small">… y ${arr.length - MAX} más</div>` : ''}</div>`;
}

export function confirmPlan(plan, title = 'Confirmar acciones') {
  return new Promise((resolve) => {
    const un = plan.requests.filter((r) => r.action === 'uninstall');
    const dis = plan.requests.filter((r) => r.action === 'disable');
    const risky = plan.requests.filter((r) => ['warning', 'unknown', 'user'].includes(r.level));
    const res = plan.requests.filter((r) => r.action === 'enable' || r.action === 'restore');
    const userName = state.info ? (state.info.users.find((u) => u.id === plan.user) || {}).name : '';
    const userTxt = plan.user !== undefined
      ? `usuario ${esc(userName || '')} (ID ${plan.user})`
      : `usuario actual (ID ${state.info ? state.info.current_user : '?'})`;

    let html = `<div class="modal-head"><h2>${esc(title)}</h2><button class="modal-x" title="Cancelar">✕</button></div><div class="modal-body">`;
    if (un.length) {
      html += `<div class="plan-section"><h3>🗑 Se desinstalarán (${un.length})</h3><p>Para el ${userTxt}. No se borra el APK original del sistema: se pueden restaurar desde el Historial.</p>${planListHtml(un)}</div>`;
    }
    if (dis.length) {
      html += `<div class="plan-section"><h3>⏸ Se desactivarán (${dis.length})</h3><p>Dejan de ejecutarse y desaparecen del lanzador. Se reactivan desde el Historial.</p>${planListHtml(dis)}</div>`;
    }
    if (res.length) {
      html += `<div class="plan-section"><h3>♻ Se restaurarán / reactivarán (${res.length})</h3><p>Volverán a estar disponibles para el ${userTxt}.</p>${planListHtml(res)}</div>`;
    }
    if (plan.skipped && plan.skipped.length) {
      html += `<div class="plan-info">⏭ Se omiten ${plan.skipped.length} app(s): ${esc(plan.skipped.map((s) => `${s.p.name || s.p.package} (${s.reason})`).join(', '))}</div>`;
    }
    if (risky.length) {
      html += `<div class="plan-warn">⚠️ <b>Revisa antes de confirmar:</b> ${risky.length} de estas apps están marcadas como Precaución, Sin catalogar o de Usuario. Pueden quitar funciones que uses o no estar verificadas para tu modelo. Si no estás seguro, desactívalas en lugar de desinstalarlas.</div>`;
    }
    if (plan.force) {
      html += `<div class="plan-info">Al confirmar aceptas que las apps con advertencia o sin catalogar se procesen bajo tu responsabilidad. Las apps desinstaladas o desactivadas se pueden recuperar en la pestaña <b>Historial</b>.</div>`;
    }
    html += `</div><div class="modal-foot">
      <button class="btn btn-ghost" id="plan-cancel">Cancelar</button>
      <button class="btn btn-primary" id="plan-ok">${un.length ? '🗑 ' : ''}Confirmar y ejecutar (${plan.requests.length})</button>
    </div>`;
    openModal(html, { closable: false });
    $('#plan-cancel').addEventListener('click', () => { closeModal(); resolve(false); });
    $('#plan-ok').addEventListener('click', () => { closeModal(); resolve(true); });
  });
}

function progressHtml(total) {
  return `<div class="modal-head"><h2>Ejecutando acciones…</h2></div>
  <div class="modal-body"><div class="progress-wrap">
    <div class="progress-bar"><div class="progress-fill" id="prog-fill" style="width:0%"></div></div>
    <div class="progress-text" id="prog-text">Preparando… (0 / ${total})</div>
    <div class="muted small">No cierres la app ni desconectes el cable USB. Cada app se procesa de una en una.</div>
  </div></div>`;
}

export function onProgress(ev) {
  const p = ev.payload;
  state.progress = p;
  const fill = $('#prog-fill');
  const text = $('#prog-text');
  if (!fill || !text) return;
  fill.style.width = `${Math.round((p.index / Math.max(1, p.total)) * 100)}%`;
  text.textContent = `${p.index}/${p.total} · ${p.ok ? '✓' : '✗'} ${p.action === 'uninstall' ? 'desinstalar' : p.action === 'disable' ? 'desactivar' : p.action === 'enable' ? 'reactivar' : 'restaurar'} ${p.package}`;
}

export async function executePlan(plan, opts = {}) {
  if (!state.activeSerial) { toast('No hay dispositivo activo.', 'warn'); return; }
  state.busy = true;
  openModal(progressHtml(plan.requests.length), { closable: false });
  try {
    const results = await invoke('run_actions', {
      serial: state.activeSerial,
      user: plan.user !== undefined ? plan.user : state.info.current_user,
      force: !!plan.force,
      brandKey: state.info.brand_key,
      deviceName: state.info.marketing_name || state.info.model || state.activeSerial,
      requests: plan.requests.map((r) => ({ package: r.package, action: r.action })),
    });
    state.busy = false;
    state.selected.clear();
    showResultsModal(results);
    await loadHistory();
    await loadInventory();
  } catch (e) {
    state.busy = false;
    closeModal();
    toast('Error al ejecutar: ' + String(e), 'error', 7000);
  }
}

function showResultsModal(results) {
  const ok = results.filter((r) => r.ok);
  const fails = results.filter((r) => !r.ok);
  const describe = (r) => `${r.action === 'uninstall' ? 'Desinstalar' : r.action === 'disable' ? 'Desactivar' : r.action === 'enable' ? 'Reactivar' : 'Restaurar'} · ${r.package}`;
  let html = `<div class="modal-head"><h2>${fails.length ? 'Acciones completadas con incidencias' : '¡Listo! Acciones completadas'}</h2><button class="modal-x">✕</button></div>
  <div class="modal-body">
    <div class="result-stats">
      <div class="result-stat ok"><div class="num" id="res-ok-num">${ok.length}</div><div class="lbl">completadas</div></div>
      <div class="result-stat fail"><div class="num" id="res-fail-num">${fails.length}</div><div class="lbl">con error</div></div>
    </div>`;
  if (ok.length) {
    html += `<div class="plan-section"><h3>✓ Completadas</h3>${planListHtml(ok.map((r) => ({ package: r.package, action: r.action, name: r.package, level: r.level, ok: true, message: r.message })))}</div>`;
  }
  if (fails.length) {
    html += `<div class="plan-section"><h3>✗ No se pudieron completar</h3><p>Estas apps siguen instaladas o activas. Puedes intentar desactivarlas o reintentar.</p><div class="fail-list">` +
      fails.map((r) => `<div class="fail-item"><b>${esc(describe(r))}</b><span>${esc(r.message)}</span></div>`).join('') + `</div></div>`;
  }
  html += `<div class="plan-info">Todo queda registrado en el <b>Historial</b> para poder restaurarlo con un clic mientras el dispositivo siga conectado.</div>
  </div><div class="modal-foot">
    <button class="btn btn-ghost" id="res-history">🕘 Ver historial</button>
    <button class="btn btn-primary" id="res-close">Cerrar</button>
  </div>`;
  openModal(html, { closable: true });
  const root = $('#modal-root');
  root.querySelectorAll('.modal-x, #res-close').forEach((b) => b.addEventListener('click', closeModal));
  $('#res-history').addEventListener('click', () => { closeModal(); setView('history'); });
}

export async function runPlan(mode) {
  if (state.busy) { toast('Espera a que termine la operación en curso.', 'warn'); return; }
  if (!state.info) { toast('Analiza un dispositivo primero.', 'warn'); return; }
  const plan = buildPlan(mode);
  if (!plan.requests.length) {
    toast(plan.skipped.length ? 'Las apps seleccionadas están protegidas o no se pueden procesar así.' : 'No hay nada que ejecutar.', 'warn');
    return;
  }
  const title = mode === 'disable' ? 'Confirmar desactivación' : 'Confirmar acciones';
  const ok = await confirmPlan(plan, title);
  if (!ok) return;
  await executePlan(plan);
}
