import { previewUrl, WORKING_REV, type AppSummary } from '../api/client.js';

const SHOW_DELAY_MS = 300;
const GAP_PX = 8;
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const peek = $<HTMLDivElement>('#app-peek');
const frame = $<HTMLIFrameElement>('#peek-frame');
const name = $<HTMLSpanElement>('#peek-name');
const info = $<HTMLSpanElement>('#peek-info');
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
let timer = 0;
let loadedKey = '';

frame.addEventListener('load', () => peek.classList.remove('loading'));

function ago(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  const [unit, ms] = UNITS.find(([, size]) => Math.abs(diff) >= size) ?? ['minute', 60_000];
  return relative.format(Math.round(diff / ms), unit);
}

function place(anchor: HTMLElement): void {
  const item = anchor.getBoundingClientRect();
  const sidebar = anchor.closest('nav')!.getBoundingClientRect();
  const top = Math.min(Math.max(GAP_PX, item.top - GAP_PX), window.innerHeight - peek.offsetHeight - GAP_PX);
  peek.style.left = `${sidebar.right + GAP_PX}px`;
  peek.style.top = `${top}px`;
}

function show(app: AppSummary, anchor: HTMLElement): void {
  const key = `${app.dir}|${app.updated}`;
  if (key !== loadedKey) {
    loadedKey = key;
    peek.classList.add('loading');
    frame.src = `${previewUrl(app.dir, WORKING_REV)}?t=${Date.parse(app.updated) || Date.now()}`;
  }
  name.textContent = app.name;
  info.textContent = app.updated ? `v${app.versions} · ${ago(app.updated)}` : `v${app.versions}`;
  place(anchor);
  peek.classList.add('open');
}

export function hide(): void {
  clearTimeout(timer);
  peek.classList.remove('open');
}

export function attachPeek(anchor: HTMLElement, app: AppSummary): void {
  const schedule = () => {
    clearTimeout(timer);
    if (app.versions) timer = window.setTimeout(() => show(app, anchor), SHOW_DELAY_MS);
  };
  anchor.addEventListener('pointerenter', schedule);
  anchor.addEventListener('focus', schedule);
  anchor.addEventListener('pointerleave', hide);
  anchor.addEventListener('blur', hide);
  anchor.addEventListener('click', hide);
}
