import { element } from '../ui/dom.js';

const SELECTED = '[aria-selected="true"], [aria-pressed="true"]';

export function mountSegmented(group: HTMLElement): () => void {
  const thumb = element('span', 'thumb');
  thumb.setAttribute('aria-hidden', 'true');
  group.prepend(thumb);

  const place = () => {
    const selected = group.querySelector<HTMLElement>(SELECTED);
    thumb.hidden = !selected;
    if (!selected || !selected.offsetWidth) return;
    thumb.style.width = `${selected.offsetWidth}px`;
    thumb.style.transform = `translateX(${selected.offsetLeft}px)`;
    requestAnimationFrame(() => group.classList.add('animated'));
  };
  const observer = new ResizeObserver(place);
  group.querySelectorAll('button').forEach((btn) => observer.observe(btn));
  return place;
}
