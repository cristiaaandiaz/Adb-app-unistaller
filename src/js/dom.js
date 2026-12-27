// Utilidades de DOM: selectores, escapado, toasts y modales.
import { state } from './state.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg, type = 'info', ms = 4200) {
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

export function openModal(html, { closable = true } = {}) {
  state.modalClosable = closable;
  $('#modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
}

export function closeModal() {
  $('#modal-root').innerHTML = '';
  state.progress = null;
}

export function bindModalClose() {
  const root = $('#modal-root');
  root.addEventListener('click', (ev) => {
    if (ev.target.classList.contains('modal-backdrop') && state.modalClosable) closeModal();
    if (ev.target.closest('.modal-x') && state.modalClosable) closeModal();
  });
}
