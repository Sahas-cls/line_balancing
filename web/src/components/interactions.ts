/**
 * App-wide pointer effects, installed once from main.tsx:
 *
 *   card glow  every .card gets --mx/--my (pointer position inside it); index.css draws a glow on its border there
 *   ripple     buttons (.btn) show a ripple from the point that was pressed
 *
 * Both are skipped for people who ask their system for reduced motion.
 */
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function installInteractions() {
  if (typeof window === 'undefined') return;

  let frame = 0;
  let last: PointerEvent | null = null;
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      last = e;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const card = (last?.target as Element | null)?.closest?.<HTMLElement>('.card');
        if (!card || !last) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${last.clientX - r.left}px`);
        card.style.setProperty('--my', `${last.clientY - r.top}px`);
      });
    },
    { passive: true },
  );

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (reduced() || e.button !== 0) return;
      const btn = (e.target as Element | null)?.closest?.<HTMLElement>('.btn, .btn-primary, .btn-secondary, .btn-ghost, .btn-danger');
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const r = btn.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      const dot = document.createElement('span');
      dot.className = 'ripple';
      dot.style.width = dot.style.height = `${size}px`;
      dot.style.left = `${e.clientX - r.left - size / 2}px`;
      dot.style.top = `${e.clientY - r.top - size / 2}px`;
      btn.appendChild(dot);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
    },
    { passive: true },
  );
}
