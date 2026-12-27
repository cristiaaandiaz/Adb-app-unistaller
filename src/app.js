'use strict';

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LEVELS = {
  removable: { icon: '🟢', label: 'Removible' },
  warning: { icon: '🟡', label: 'Precaución' },
  disable_only: { icon: '🟠', label: 'Solo desactivar' },
  unknown: { icon: '⚪', label: 'Sin catalogar' },
  user: { icon: '🔵', label: 'Usuario' },
  protected: { icon: '⛔', label: 'Protegida' },
};

const STAT_DEFS = [
  { key: 'recommended', label: 'Recomendadas', icon: '✨', match: (p) => ['removable', 'warning', 'disable_only'].includes(p.level) },
  { key: 'removable', label: 'Removibles', icon: '🟢', match: (p) => p.level === 'removable' },
  { key: 'warning', label: 'Precaución', icon: '🟡', match: (p) => p.level === 'warning' },
  { key: 'disable_only', label: 'Solo desactivar', icon: '🟠', match: (p) => p.level === 'disable_only' },
  { key: 'unknown', label: 'Sin catalogar', icon: '⚪', match: (p) => p.level === 'unknown' },
  { key: 'user', label: 'Usuario', icon: '🔵', match: (p) => p.level === 'user' },
  { key: 'protected', label: 'Protegidas', icon: '⛔', match: (p) => p.level === 'protected' },
  { key: 'all', label: 'Todas', icon: '📦', match: () => true },
];

const BRAND_LABELS = {
  samsung: 'Samsung', xiaomi: 'Xiaomi / Redmi / POCO', google: 'Google Pixel', motorola: 'Motorola',
  huawei: 'Huawei', honor: 'Honor', oneplus: 'OnePlus', oppo: 'OPPO', realme: 'realme', vivo: 'vivo / iQOO',
  nokia: 'Nokia', lg: 'LG', sony: 'Sony', zte: 'ZTE', tcl: 'TCL / Alcatel', asus: 'ASUS', lenovo: 'Lenovo',
  tecno: 'Tecno', infinix: 'Infinix', itel: 'itel', wiko: 'Wiko', nothing: 'Nothing', fairphone: 'Fairphone',
  amazon: 'Amazon', meizu: 'Meizu', generic: 'Genérico',
};

const GUIDE_LIST = [
  ['generic', 'Genérico / cualquier Android'],
  ['samsung', 'Samsung (One UI)'],
  ['xiaomi', 'Xiaomi / Redmi / POCO (MIUI / HyperOS)'],
  ['huawei', 'Huawei (EMUI)'],
  ['honor', 'Honor (MagicOS)'],
  ['motorola', 'Motorola (My UX)'],
  ['oppo', 'OPPO / Realme / OnePlus (ColorOS / OxygenOS)'],
  ['vivo', 'vivo / iQOO (Funtouch OS / OriginOS)'],
  ['google', 'Google Pixel'],
  ['sony', 'Sony Xperia'],
];

const GUIDES = {
  generic: {
    steps: [
      'Ajustes → Acerca del teléfono.',
      'Pulsa 7 veces «Número de compilación» hasta que diga «Ya eres desarrollador».',
      'Ajustes → Sistema (o Ajustes adicionales) → Opciones de desarrollador.',
      'Activa «Depuración USB».',
      'Conecta el cable al PC y, cuando aparezca «¿Permitir depuración USB?», marca «Siempre permitir» y pulsa Permitir.',
    ],
    note: '',
  },
  samsung: {
    steps: [
      'Ajustes → Acerca del teléfono → Información del software.',
      'Pulsa 7 veces «Número de compilación» (te pedirá el PIN o patrón).',
      'Ajustes → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?» (marca «Siempre permitir»).',
    ],
    note: 'Si el teléfono es de empresa o tiene Knox activo, algunas apps estarán bloqueadas por política: solo podrás desactivarlas.',
  },
  xiaomi: {
    steps: [
      'Ajustes → Sobre el teléfono → pulsa 7 veces «Versión de MIUI / HyperOS».',
      'Ajustes → Ajustes adicionales → Opciones de desarrollador.',
      'Activa «Depuración USB» y también «Depuración USB (Ajustes de seguridad)» (pide cuenta Mi e internet).',
      'Conecta el cable y acepta el aviso de depuración USB.',
    ],
    note: 'Sin «Depuración USB (Ajustes de seguridad)» MIUI/HyperOS bloquea la desinstalación de apps del sistema por ADB. Para quitar anuncios, desinstala MSA, Anuncios del sistema MIUI y Carrusel de fondos.',
  },
  huawei: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema y actualizaciones → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: 'En equipos sin servicios de Google no desinstales HMS (Huawei Mobile Services): muchas apps dependen de él. La app lo marca como protegido.',
  },
  honor: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema y actualizaciones → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  motorola: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable, elige «Transferir archivos» si lo pide, y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  oppo: {
    steps: [
      'Ajustes → Acerca del dispositivo → Versión (o «Número de compilación») → pulsa 7 veces.',
      'Ajustes → Sistema (o Ajustes adicionales) → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  vivo: {
    steps: [
      'Ajustes → Información del teléfono → Versión de software → pulsa 7 veces.',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  google: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  sony: {
    steps: [
      'Ajustes → Información del teléfono → Número de compilación → pulsa 7 veces.',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
};

function guideKeyFor(brandKey) {
  if (['samsung', 'xiaomi', 'huawei', 'honor', 'motorola', 'vivo', 'google', 'sony'].includes(brandKey)) return brandKey;
  if (['oppo', 'realme', 'oneplus'].includes(brandKey)) return 'oppo';
  return 'generic';
}

const state = {
  view: 'device',
  devices: [],
  activeSerial: null,
  info: null,
  packages: [],
  dbInfo: null,
  adb: null,
  filter: { level: 'recommended', search: '', category: '', runningOnly: false },
  selected: new Set(),
  /** package -> data URL del icono (o null si no se pudo obtener) */
  icons: new Map(),
  /** paquetes cuyo icono aún se está extrayendo */
  iconsPending: new Set(),
  busy: false,
  history: [],
  devicesJson: '',
  modalClosable: true,
  progress: null,
};

function toast(msg, type = 'info', ms = 4200) {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .25s';
    setTimeout(() => el.remove(), 260);
  }, ms);
}

/* ============================ MODALES ============================ */

function openModal(html, { closable = true } = {}) {
  state.modalClosable = closable;
  $('#modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
}

function closeModal() {
  $('#modal-root').innerHTML = '';
  state.progress = null;
}

function bindModalClose() {
  const root = $('#modal-root');
  root.addEventListener('click', (ev) => {
    if (ev.target.classList.contains('modal-backdrop') && state.modalClosable) closeModal();
    if (ev.target.closest('.modal-x') && state.modalClosable) closeModal();
  });
}

/* ============================ ADB / DISPOSITIVOS ============================ */

async function refreshAdbStatus() {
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

function renderDeviceChip() {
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

async function pollDevices(manual = false) {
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

function renderDetectedDevices() {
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

function renderConnectView() {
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

/* ============================ VISTA DISPOSITIVO ============================ */

function renderLoading(text = 'Leyendo las apps del dispositivo…') {
  const el = $('#view-device');
  if (!el) return;
  el.innerHTML = `<div class="loading-box"><div class="spinner"></div><div>${esc(text)}</div><div class="muted small">Puede tardar unos segundos en teléfonos con muchas apps.</div></div>`;
}

function renderDeviceError(message) {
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

async function selectDevice(serial) {
  stopIconLoading();
  state.activeSerial = serial;
  state.info = null;
  state.packages = [];
  state.selected.clear();
  state.filter = { level: 'recommended', search: '', category: '', runningOnly: false };
  setView('device');
  await loadInventory();
}

async function loadInventory() {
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

/* ============================ ICONOS DE APPS ============================ */

let iconDebounce = null;

function fallbackIconHtml(p, name) {
  const ch = (String(name || p.package || '?').trim()[0] || '?').toUpperCase();
  let h = 2166136261;
  for (const c of p.package) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const hue = h % 360;
  return `<span class="pkg-icon pkg-icon-fallback" style="background:linear-gradient(135deg,hsl(${hue} 48% 40%),hsl(${(hue + 36) % 360} 52% 27%))">${esc(ch)}</span>`;
}

function iconHtml(p) {
  const data = state.icons.get(p.package);
  if (data) return `<img class="pkg-icon" src="${data}" alt="" loading="lazy" draggable="false" />`;
  return fallbackIconHtml(p, p.name || p.package);
}

function updateIconsIndicator() {
  const el = $('#icons-indicator');
  if (!el) return;
  const n = state.iconsPending.size;
  el.classList.toggle('hidden', n === 0);
  if (n > 0) el.textContent = `🖼 Cargando iconos… ${n}`;
}

function applyRowIcon(pkg) {
  const data = state.icons.get(pkg);
  if (!data) return;
  const slot = document.querySelector(`.pkg-row[data-pkg="${CSS.escape(pkg)}"] .pkg-icon-slot`);
  if (!slot) return;
  const img = document.createElement('img');
  img.className = 'pkg-icon';
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.src = data;
  slot.replaceChildren(img);
}

function onIconLoaded(ev) {
  const payload = ev && ev.payload ? ev.payload : ev;
  if (!payload || payload.serial !== state.activeSerial) return;
  state.icons.set(payload.package, payload.icon || null);
  state.iconsPending.delete(payload.package);
  applyRowIcon(payload.package);
  updateIconsIndicator();
}

function requestIcons(items) {
  const serial = state.activeSerial;
  if (!serial || !items.length) return;
  state.iconsPending = new Set(items.map((i) => i.package));
  updateIconsIndicator();
  invoke('load_icons', { serial, items })
    .catch(() => { state.iconsPending.clear(); updateIconsIndicator(); });
}

/** Pide los iconos que falten dando prioridad a los visibles ahora mismo. */
function startIconLoading(immediate = false) {
  clearTimeout(iconDebounce);
  const run = () => {
    const serial = state.activeSerial;
    if (!serial) return;
    // Solo se piden los iconos de las apps visibles con el filtro actual: así el
    // primer análisis es rápido y no se descargan APK que el usuario no va a ver.
    const visible = filteredPackages().slice(0, 500);
    const missing = [];
    for (const p of visible) {
      if (state.icons.has(p.package)) continue;
      if (!p.path) { state.icons.set(p.package, null); continue; }
      missing.push(p);
    }
    if (!missing.length) {
      if (state.iconsPending.size) {
        state.iconsPending.clear();
        updateIconsIndicator();
        invoke('cancel_icons').catch(() => {});
      }
      return;
    }
    // Si lo que falta visible ya está en cola, no reinicies la extracción.
    if (state.iconsPending.size === missing.length && missing.every((p) => state.iconsPending.has(p.package))) return;
    requestIcons(missing.map((p) => ({ package: p.package, path: p.path })));
  };
  if (immediate) run(); else iconDebounce = setTimeout(run, 350);
}

function stopIconLoading() {
  clearTimeout(iconDebounce);
  state.iconsPending.clear();
  state.icons = new Map();
  updateIconsIndicator();
  invoke('cancel_icons').catch(() => {});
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

function renderAll() {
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

function filteredPackages() {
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

function renderList() {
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

/* ============================ PLANES Y EJECUCIÓN ============================ */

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

function confirmPlan(plan, title = 'Confirmar acciones') {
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

function onProgress(ev) {
  const p = ev.payload;
  state.progress = p;
  const fill = $('#prog-fill');
  const text = $('#prog-text');
  if (!fill || !text) return;
  fill.style.width = `${Math.round((p.index / Math.max(1, p.total)) * 100)}%`;
  text.textContent = `${p.index}/${p.total} · ${p.ok ? '✓' : '✗'} ${p.action === 'uninstall' ? 'desinstalar' : p.action === 'disable' ? 'desactivar' : p.action === 'enable' ? 'reactivar' : 'restaurar'} ${p.package}`;
}

async function executePlan(plan, opts = {}) {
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

async function runPlan(mode) {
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

/* ============================ HISTORIAL ============================ */

async function loadHistory() {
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

function renderHistory() {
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

async function restoreEntry(id) {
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

/* ============================ AJUSTES ============================ */

async function openSettings() {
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
      </div>
      <p class="muted small" style="margin-top:10px">Las apps de sistema que no están en el catálogo aparecen como «Sin catalogar» y puedes gestionarlas manualmente; las apps de terceros aparecen como «Usuario». Los componentes críticos siempre están protegidos.</p>
    </section>
    <div class="divider"></div>
    <section>
      <h3>Acerca de</h3>
      <p class="muted small">ADB Debloater v0.2.0 · Desinstala y desactiva bloatware sin root mediante ADB. Todo se aplica solo al usuario actual del dispositivo y es reversible desde el Historial.</p>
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

/* ============================ NAVEGACIÓN ============================ */

function setView(view) {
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

window.addEventListener('DOMContentLoaded', init);
