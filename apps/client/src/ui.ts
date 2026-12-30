// Small DOM overlays on top of the map: toasts, tooltip, game-over screen.
const toasts = document.getElementById('toasts')!;
const tip = document.getElementById('tooltip')!;
const overlay = document.getElementById('overlay')!;

export function toast(html: string, kind: 'info' | 'good' | 'bad' | 'omnius' = 'info', ms = 3500) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = html;
  toasts.append(el);
  while (toasts.children.length > 3) toasts.firstElementChild!.remove();
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

export function showTip(html: string, x: number, y: number) {
  tip.innerHTML = html;
  tip.hidden = false;
  // Keep the tooltip on screen near the right and bottom edges.
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(x + 16, innerWidth - r.width - 8)}px`;
  tip.style.top = `${Math.min(y + 16, innerHeight - r.height - 8)}px`;
}

export const hideTip = () => (tip.hidden = true);

export function showOverlay(title: string, text: string, good: boolean, onNew: () => void) {
  overlay.innerHTML = `<div class="card ${good ? 'good' : 'bad'}"><h2>${title}</h2><p>${text}</p>
    <div class="row"><button data-o="new">New game</button><button data-o="close" class="secondary">Look at the map</button></div></div>`;
  overlay.hidden = false;
  overlay.onclick = (e) => {
    const act = (e.target as HTMLElement).dataset.o;
    if (act) overlay.hidden = true;
    if (act === 'new') onNew();
  };
}
