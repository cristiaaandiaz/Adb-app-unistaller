// Estado de adb, detección de dispositivos y vista de conexión inicial.
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, esc, toast } from './dom.js';
import { GUIDE_LIST, GUIDES } from './constants.js';
import { selectDevice } from './inventory.js';

export async function refreshAdbStatus() {
  try {
    state.adb = await invoke('adb_status');
  } catch (e) {
    state.adb = { ok: false, message: String(e), path: '', source: '', version: null };
  }
  const el = $('#adb-status');
  if (state.adb.ok) {
    const m = /version\s+([\d.]+)/i.exec(state.adb.version || '');
    const ver = m ? m[1] : state.adb.version || '';
    const src = { bundled: 'incluido en la app', custom: 'ruta personalizada', dev: 'recursos de desarrollo', path: 'adb del sistema' }[state.adb.source] || '';
    el.classList.remove('error');
    el.innerHTML = `<span class="dot"></span>adb ${esc(ver)}<br>${esc(src)}`;
    el.title = state.adb.path || '';
  } else {
    el.classList.add('error');
    el.innerHTML = `<span class="dot"></span>adb no disponible<br>${esc(state.adb.message || '')}`;
    el.title = state.adb.path || '';
  }
}

export function renderDeviceChip() {
  const chip = $('#device-chip');
  if (!state.activeSerial) {
    const ready = state.devices.filter((d) => d.state === 'device').length;
    chip.className = 'device-chip';
    chip.innerHTML = `<span class="dot"></span>${ready ? `${ready} dispositivo(s) listo(s) para analizar` : 'Sin dispositivo conectado'}`;
    return;
  }
  const dev = state.devices.find((d) => d.serial === state.activeSerial);
  const online = !!dev && dev.state === 'device';
  const info = state.info;
  const name = info ? (info.marketing_name || info.model || state.activeSerial) : state.activeSerial;
  chip.className = 'device-chip ' + (online ? 'online' : 'offline');
  chip.innerHTML = `<span class="dot"></span>${esc(name)}${info ? ` · ${esc(info.manufacturer)} · Android ${esc(info.android_version)}` : ''}${online ? '' : ' · desconectado'}`;
}

export async function pollDevices(manual = false) {
  if (state.busy) return;
  try {
    state.devices = await invoke('list_devices');
  } catch (e) {
    if (manual) toast(String(e), 'error');
    return;
  }
  const json = JSON.stringify(state.devices);
  const changed = json !== state.devicesJson;
  state.devicesJson = json;
  if (changed || manual) {
    renderDeviceChip();
    if (state.view === 'device' && !state.activeSerial) renderDetectedDevices();
  }
}

function stateBadge(d) {
  switch (d.state) {
    case 'device': return { cls: 'chip-green', text: '● Listo' };
    case 'unauthorized': return { cls: 'chip-amber', text: '⚠ Sin autorizar' };
    case 'offline': return { cls: 'chip-amber', text: '⚠ Desconectado' };
    case 'no_permissions': return { cls: 'chip-amber', text: '⚠ Sin permisos' };
    default: return { cls: 'chip-amber', text: d.state };
  }
}

export function renderDetectedDevices() {
  const box = $('#detected-list');
  if (!box) return;
  if (!state.devices.length) {
    box.innerHTML = `<div class="empty-box">No se detecta ningún dispositivo.<br>Conecta el cable USB, desbloquea el teléfono y acepta el aviso de depuración USB. Lo comprobamos automáticamente cada 2 segundos.</div>`;
    return;
  }
  box.innerHTML = `<div class="detected">` + state.devices.map((d) => {
    const b = stateBadge(d);
    let hint = '';
    let action = '';
    if (d.state === 'device') {
      hint = 'Autorizado y listo para analizar.';
      action = `<button class="btn btn-primary" data-analyze="${esc(d.serial)}">Analizar dispositivo</button>`;
    } else if (d.state === 'unauthorized') {
      hint = 'Desbloquea el teléfono y pulsa «Permitir» en el aviso «¿Permitir depuración USB?». Si no aparece, desconecta y vuelve a conectar el cable.';
    } else if (d.state === 'offline') {
      hint = 'El teléfono no responde. Desconecta y reconecta el cable, o desactiva y reactiva la depuración USB.';
    } else if (d.state === 'no_permissions') {
      hint = 'Linux: faltan reglas udev para tu usuario (o ejecuta adb como root una vez).';
    } else {
      hint = 'Estado: ' + d.state;
    }
    return `<div class="detected-row">
      <div class="dev-ico">📱</div>
      <div class="dev-main">
        <div class="dev-title">${esc(d.model || d.serial)} <span class="chip ${b.cls}">${esc(b.text)}</span></div>
        <div class="dev-sub">${esc(d.serial)}${d.product ? ' · ' + esc(d.product) : ''}${d.is_wireless ? ' · inalámbrico' : ''}</div>
        <div class="dev-sub">${esc(hint)}</div>
      </div>
      ${action}
    </div>`;
  }).join('') + `</div>`;
}

function renderGuide() {
  const key = $('#guide-brand')?.value || 'generic';
  const g = GUIDES[key] || GUIDES.generic;
  const body = $('#guide-body');
  if (!body) return;
  body.innerHTML = `<ol>${g.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` + (g.note ? `<div class="guide-note">💡 ${esc(g.note)}</div>` : '');
}

export function renderConnectView() {
  const el = $('#view-device');
  el.innerHTML = `
  <div class="connect">
    <section class="card hero">
      <h1>Libera tu Android del bloatware</h1>
      <p class="muted">Conecta el teléfono por USB (o ADB inalámbrico), elige las apps y desinstálalas o desactívalas para el usuario actual. Sin root y 100 % reversible desde el Historial.</p>
      <div class="steps">
        <div class="step"><span class="step-n">1</span><div><b>Activa las opciones de desarrollador</b><br><span class="muted">Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».</span></div></div>
        <div class="step"><span class="step-n">2</span><div><b>Activa la depuración USB</b><br><span class="muted">Ajustes → Opciones de desarrollador → «Depuración USB». En Xiaomi activa también «Depuración USB (ajustes de seguridad)».</span></div></div>
        <div class="step"><span class="step-n">3</span><div><b>Conecta el cable y acepta el aviso</b><br><span class="muted">Desbloquea el teléfono y pulsa «Permitir» en «¿Permitir depuración USB?».</span></div></div>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Dispositivos detectados</h2><button id="btn-rescan" class="btn btn-ghost btn-sm">↻ Buscar de nuevo</button></div>
      <div id="detected-list"></div>
    </section>
    <div class="grid-2">
      <section class="card">
        <h2>Guía por marca</h2>
        <p class="muted small">Cada marca esconde las opciones de desarrollador en un sitio distinto.</p>
        <select id="guide-brand" class="input" style="margin-top:10px">
          ${GUIDE_LIST.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}
        </select>
        <div id="guide-body" class="guide-body"></div>
      </section>
      <section class="card">
        <h2>ADB inalámbrico (Android 11+)</h2>
        <p class="muted small">Ajustes → Opciones de desarrollador → «Depuración inalámbrica». Actívala (con Wi-Fi), pulsa «Emparejar dispositivo con código» y copia la IP:puerto y el código que muestra.</p>
        <label class="field-label">IP:puerto de emparejamiento</label>
        <input id="pair-addr" class="input" placeholder="192.168.1.50:37821" autocomplete="off" />
        <label class="field-label">Código de 6 dígitos</label>
        <input id="pair-code" class="input" placeholder="123456" inputmode="numeric" autocomplete="off" />
        <button id="btn-pair" class="btn btn-secondary btn-block" style="margin-top:10px">Emparejar</button>
        <div class="divider"></div>
        <label class="field-label">IP:puerto de conexión (el que aparece en «Depuración inalámbrica»)</label>
        <div class="row-gap"><input id="conn-addr" class="input" placeholder="192.168.1.50:40001" autocomplete="off" /><button id="btn-connect" class="btn btn-secondary">Conectar</button></div>
      </section>
    </div>
  </div>`;

  $('#guide-brand').addEventListener('change', renderGuide);
  renderGuide();
  renderDetectedDevices();

  $('#btn-rescan').addEventListener('click', async () => {
    await pollDevices(true);
    renderDetectedDevices();
  });

  $('#detected-list').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-analyze]');
    if (btn) selectDevice(btn.dataset.analyze);
  });

  $('#btn-pair').addEventListener('click', async () => {
    const addr = $('#pair-addr').value.trim();
    const code = $('#pair-code').value.trim();
    if (!addr || !code) { toast('Escribe la IP:puerto y el código de emparejamiento.', 'warn'); return; }
    const btn = $('#btn-pair');
    btn.disabled = true; btn.textContent = 'Emparejando…';
    try {
      await invoke('pair_device', { addr, code });
      toast('Emparejado correctamente. Ahora escribe la IP:puerto de conexión y pulsa Conectar.', 'ok', 6000);
      $('#conn-addr').value = addr.replace(/:\d+$/, '') + ':' + addr.replace(/:\d+$/, '');
    } catch (e) {
      toast(String(e), 'error', 7000);
    }
    btn.disabled = false; btn.textContent = 'Emparejar';
  });

  $('#btn-connect').addEventListener('click', async () => {
    const addr = $('#conn-addr').value.trim();
    if (!addr) { toast('Escribe la IP:puerto de conexión.', 'warn'); return; }
    const btn = $('#btn-connect');
    btn.disabled = true; btn.textContent = 'Conectando…';
    try {
      await invoke('connect_device', { addr });
      toast('Conectado. El dispositivo aparecerá en la lista.', 'ok');
      await pollDevices(true);
      renderDetectedDevices();
    } catch (e) {
      toast(String(e), 'error', 7000);
    }
    btn.disabled = false; btn.textContent = 'Conectar';
  });
}
