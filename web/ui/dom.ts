const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export const dom = {
  pick: $<HTMLButtonElement>('#pick'),
  workspace: $<HTMLSpanElement>('#workspace'),
  appsSection: $<HTMLElement>('#apps-section'),
  apps: $<HTMLUListElement>('#apps'),
  newApp: $<HTMLButtonElement>('#new-app'),
  project: $<HTMLDivElement>('#project'),
  versions: $<HTMLOListElement>('#versions'),
  promptForm: $<HTMLFormElement>('#prompt-form'),
  prompt: $<HTMLTextAreaElement>('#prompt'),
  send: $<HTMLButtonElement>('#send'),
  status: $<HTMLSpanElement>('#status'),
  frame: $<HTMLIFrameElement>('#frame'),
  previewLabel: $<HTMLSpanElement>('#preview-label'),
  openTab: $<HTMLAnchorElement>('#open-tab'),
};

export function setStatus(text: string, isError = false): void {
  dom.status.textContent = text;
  dom.status.className = isError ? 'error' : 'muted';
}

export function linkButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'link';
  btn.textContent = label;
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
