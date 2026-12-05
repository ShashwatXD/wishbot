const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export const dom = {
  pick: $<HTMLButtonElement>('#pick'),
  workspace: $<HTMLSpanElement>('#workspace'),
  projectsSection: $<HTMLElement>('#projects-section'),
  projects: $<HTMLUListElement>('#projects'),
  newProject: $<HTMLButtonElement>('#new-project'),
  historyButton: $<HTMLButtonElement>('#history-button'),
  historyMenu: $<HTMLDivElement>('#history-menu'),
  historyList: $<HTMLOListElement>('#history-list'),
  chatTitle: $<HTMLSpanElement>('#chat-title'),
  log: $<HTMLDivElement>('#log'),
  promptForm: $<HTMLFormElement>('#prompt-form'),
  target: $<HTMLSpanElement>('#target'),
  prompt: $<HTMLTextAreaElement>('#prompt'),
  send: $<HTMLButtonElement>('#send'),
  skillButton: $<HTMLButtonElement>('#skill-button'),
  skillMenu: $<HTMLDivElement>('#skill-menu'),
  skillList: $<HTMLDivElement>('#skill-list'),
  status: $<HTMLSpanElement>('#status'),
  sidebar: $<HTMLElement>('.sidebar'),
  chat: $<HTMLElement>('.chat'),
  resizer: $<HTMLDivElement>('#resizer'),
  tabPreview: $<HTMLButtonElement>('#tab-preview'),
  tabCode: $<HTMLButtonElement>('#tab-code'),
  devices: $<HTMLDivElement>('#devices'),
  deviceDesktop: $<HTMLButtonElement>('#device-desktop'),
  deviceMobile: $<HTMLButtonElement>('#device-mobile'),
  openMenuButton: $<HTMLButtonElement>('#open-menu-button'),
  openMenu: $<HTMLDivElement>('#open-menu'),
  openTab: $<HTMLAnchorElement>('#open-tab'),
  openEditor: $<HTMLButtonElement>('#open-editor'),
  stage: $<HTMLDivElement>('#stage'),
  frame: $<HTMLIFrameElement>('#frame'),
  codeView: $<HTMLDivElement>('#code-view'),
  codeFile: $<HTMLDivElement>('#code-file'),
  code: $<HTMLPreElement>('#code'),
  previewLabel: $<HTMLSpanElement>('#preview-label'),
  filesCard: $<HTMLElement>('#files-card'),
  files: $<HTMLUListElement>('#files'),
};

export function setStatus(text: string, isError = false): void {
  dom.status.textContent = text;
  dom.status.classList.toggle('error', isError);
}

export function replay(el: HTMLElement, className: string): void {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

export function textButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = element('button', 'text-button', label);
  btn.type = 'button';
  btn.onclick = onClick;
  return btn;
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (string | Node)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...children);
  return el;
}
