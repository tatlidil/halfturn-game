// Tiny DOM helpers. Text always goes in as text, never as HTML.

type Child = Node | string | null | undefined | false;
type Props = { [k: string]: unknown };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Line icons, drawn on a 24 × 24 grid. */
const PATHS: Record<string, string[]> = {
  back: ['M15 5l-7 7 7 7'],
  gear: [
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
    'M19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7.6 7.6 0 0 1-2 1.1l-.3 2h-3.6l-.3-2a7.6 7.6 0 0 1-2-1.1l-1.9.7L5.4 14.7l1.6-1.2a7.7 7.7 0 0 1 0-2.9L5.4 9.3l1.8-3.1 1.9.7a7.6 7.6 0 0 1 2-1.1l.3-2h3.6l.3 2a7.6 7.6 0 0 1 2 1.1l1.9-.7 1.8 3.1-1.6 1.2a7.7 7.7 0 0 1 0 2.9z',
  ],
  undo: ['M9 7L4.5 11.5 9 16', 'M5 11.5h9.5a5 5 0 0 1 0 10H11'],
  hint: ['M9.5 18.5h5', 'M10 21.5h4', 'M12 2.8a6.2 6.2 0 0 0-3.6 11.3c.7.5 1.1 1.3 1.1 2.1v.3h5v-.3c0-.8.4-1.6 1.1-2.1A6.2 6.2 0 0 0 12 2.8z'],
  restart: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4.5 3.5v4h4'],
  share: ['M12 3.5v11', 'M8 7.5l4-4 4 4', 'M6.5 11H5.5v9.5h13V11h-1'],
  chevron: ['M9 5l7 7-7 7'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  help: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.7 9.4a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.5v.5', 'M12 16.6v.3'],
};

export function icon(name: keyof typeof PATHS | string, size = 24): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  for (const d of PATHS[name] ?? []) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
