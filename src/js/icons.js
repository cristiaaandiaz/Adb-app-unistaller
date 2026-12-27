// Carga progresiva de iconos de apps (extraídos del APK en el teléfono).
import { invoke } from './tauri.js';
import { state } from './state.js';
import { $, esc } from './dom.js';
import { filteredPackages } from './inventory.js';

let iconDebounce = null;

export function fallbackIconHtml(p, name) {
  const ch = (String(name || p.package || '?').trim()[0] || '?').toUpperCase();
  let h = 2166136261;
  for (const c of p.package) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const hue = h % 360;
  return `<span class="pkg-icon pkg-icon-fallback" style="background:linear-gradient(135deg,hsl(${hue} 48% 40%),hsl(${(hue + 36) % 360} 52% 27%))">${esc(ch)}</span>`;
}

export function iconHtml(p) {
  const data = state.icons.get(p.package);
  if (data) return `<img class="pkg-icon" src="${data}" alt="" loading="lazy" draggable="false" />`;
  return fallbackIconHtml(p, p.name || p.package);
}

export function updateIconsIndicator() {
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

export function onIconLoaded(ev) {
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
export function startIconLoading(immediate = false) {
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

export function stopIconLoading() {
  clearTimeout(iconDebounce);
  state.iconsPending.clear();
  state.icons = new Map();
  updateIconsIndicator();
  invoke('cancel_icons').catch(() => {});
}
