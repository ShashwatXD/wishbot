import { dom } from '../ui/dom.js';

const WIDTH_KEY = 'wishbot.chatWidth';
const KEY_STEP_PX = 24;
const HALF_HANDLE_PX = 4;

const cssPx = (name: string) => parseFloat(getComputedStyle(document.body).getPropertyValue(name));

function setChatWidth(width: number): void {
  const left = dom.sidebar.getBoundingClientRect().right;
  const max = window.innerWidth - left - dom.resizer.offsetWidth - cssPx('--panel-min');
  const clamped = Math.round(Math.max(cssPx('--chat-min'), Math.min(width, max)));
  document.body.style.setProperty('--chat-width', `${clamped}px`);
  dom.resizer.setAttribute('aria-valuenow', String(clamped));
  localStorage.setItem(WIDTH_KEY, String(clamped));
}

function reset(): void {
  document.body.style.removeProperty('--chat-width');
  localStorage.removeItem(WIDTH_KEY);
}

export function mountResizer(): void {
  const saved = Number(localStorage.getItem(WIDTH_KEY));
  if (saved) setChatWidth(saved);

  dom.resizer.addEventListener('pointerdown', (e) => {
    dom.resizer.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
  });
  dom.resizer.addEventListener('pointermove', (e) => {
    if (!dom.resizer.hasPointerCapture(e.pointerId)) return;
    setChatWidth(e.clientX - dom.sidebar.getBoundingClientRect().right - HALF_HANDLE_PX);
  });
  dom.resizer.addEventListener('pointerup', (e) => {
    dom.resizer.releasePointerCapture(e.pointerId);
    document.body.classList.remove('resizing');
  });
  dom.resizer.addEventListener('dblclick', reset);
  dom.resizer.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' ? -KEY_STEP_PX : e.key === 'ArrowRight' ? KEY_STEP_PX : 0;
    if (!step) return;
    e.preventDefault();
    setChatWidth(dom.chat.getBoundingClientRect().width + step);
  });
  window.addEventListener('resize', () => localStorage.getItem(WIDTH_KEY) && setChatWidth(dom.chat.getBoundingClientRect().width));
}
