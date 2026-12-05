import { previewUrl, type AppState } from '../api/client.js';
import { dom, element, replay } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import type { Actions, ViewState } from '../ui/state.js';
import { mountSegmented } from './segmented.js';

const TEXT_TYPE = /^text\/|json|javascript|xml|svg/;
const loaded = { preview: '', code: '' };
let codeRequest = 0;
const placeThumbs: (() => void)[] = [];

const fileUrl = (dir: string, rev: string, rel: string) => previewUrl(dir, rev) + rel.split('/').map(encodeURIComponent).join('/');

function renderControls(state: ViewState): void {
  for (const tab of [dom.tabPreview, dom.tabCode]) tab.setAttribute('aria-selected', String(tab.dataset.tab === state.tab));
  for (const btn of [dom.deviceDesktop, dom.deviceMobile]) btn.setAttribute('aria-pressed', String(btn.dataset.device === state.device));
  dom.devices.hidden = state.tab !== 'preview';
  dom.stage.hidden = state.tab !== 'preview';
  dom.codeView.hidden = state.tab !== 'code';
  dom.stage.classList.toggle('mobile', state.device === 'mobile');
  dom.stage.classList.toggle('loading', !!state.restoring);
  placeThumbs.forEach((place) => place());
}

function renderFiles(state: ViewState, actions: Actions): void {
  const files = state.app?.files ?? [];
  dom.filesCard.hidden = !files.length;
  dom.files.replaceChildren(
    ...files.map((f) => {
      const btn = element('button', state.tab === 'code' && f === state.file ? 'active' : '', icon('file', 15), f);
      btn.type = 'button';
      btn.onclick = () => actions.selectFile(f);
      return element('li', '', btn);
    }),
  );
}

function renderPreview(project: AppState, state: ViewState): void {
  const url = previewUrl(project.dir, state.viewing);
  const key = `${url}|${project.versions[0]?.id}|${project.files.join()}`;
  if (key === loaded.preview) return;
  loaded.preview = key;
  dom.frame.classList.add('loading-frame');
  dom.frame.src = `${url}?t=${Date.now()}`;
  dom.openTab.href = url;
}

async function codeLines(url: string, file: string): Promise<string[]> {
  const res = await fetch(url);
  if (!res.ok) return [`${file} is not in this version.`];
  return TEXT_TYPE.test(res.headers.get('content-type') ?? '') ? (await res.text()).split('\n') : ['Binary file, not shown.'];
}

async function renderCode(project: AppState, state: ViewState): Promise<void> {
  const url = fileUrl(project.dir, state.viewing, state.file);
  const key = `${url}|${project.versions[0]?.id}`;
  if (key === loaded.code) return;
  loaded.code = key;
  const request = ++codeRequest;
  dom.codeFile.textContent = state.file;
  const lines = await codeLines(url, state.file).catch((err: Error) => [err.message]);
  if (request !== codeRequest) return;
  dom.code.replaceChildren(...lines.map((line) => element('span', 'line', line)));
  replay(dom.code, 'swap');
}

export function renderPanel(state: ViewState, actions: Actions): void {
  renderControls(state);
  renderFiles(state, actions);
  const project = state.app;
  dom.openMenuButton.hidden = !project?.versions.length;
  dom.stage.classList.toggle('empty', !project?.versions.length);
  if (!project?.versions.length) {
    dom.frame.removeAttribute('src');
    dom.frame.classList.remove('loading-frame');
    dom.code.replaceChildren();
    dom.codeFile.textContent = '';
    dom.previewLabel.textContent = '';
    loaded.preview = loaded.code = '';
    return;
  }
  const old = project.versions.find((v) => v.id === state.viewing);
  dom.previewLabel.textContent = old ? `v${old.n} · older version` : `v${project.versions[0]!.n} · current`;
  renderPreview(project, state);
  if (state.tab === 'code') void renderCode(project, state);
}

export function mountPanel(actions: Actions, onOpenEditor: () => void): void {
  dom.tabPreview.prepend(icon('globe', 16));
  dom.tabCode.prepend(icon('code', 16));
  dom.deviceDesktop.append(icon('monitor', 15));
  dom.deviceMobile.append(icon('phone', 15));
  dom.openMenuButton.append(icon('external', 15));
  dom.openTab.prepend(icon('globe', 15));
  dom.openEditor.prepend(icon('code', 15));
  placeThumbs.push(mountSegmented(dom.tabPreview.parentElement!), mountSegmented(dom.devices));
  dom.frame.addEventListener('load', () => dom.frame.classList.remove('loading-frame'));
  dom.tabPreview.onclick = () => actions.setTab('preview');
  dom.tabCode.onclick = () => actions.setTab('code');
  dom.deviceDesktop.onclick = () => actions.setDevice('desktop');
  dom.deviceMobile.onclick = () => actions.setDevice('mobile');
  dom.openMenu.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    const anchor = dom.openMenuButton.getBoundingClientRect();
    dom.openMenu.style.top = `${anchor.bottom + 6}px`;
    dom.openMenu.style.left = `${anchor.right - dom.openMenu.offsetWidth}px`;
  });
  dom.openTab.addEventListener('click', () => dom.openMenu.hidePopover());
  dom.openEditor.onclick = () => {
    dom.openMenu.hidePopover();
    onOpenEditor();
  };
}
