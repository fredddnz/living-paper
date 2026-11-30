// Small effects shared by the story, the show and the pictures: a burst of confetti, a number that
// counts to its new value, a shake for a wrong answer, a pop for a right one.
// Each effect leaves a data attribute behind, so a test (or assistive code) can tell that it happened
// without watching pixels, and each one skips the motion when the reader asked for reduced motion.

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const CONFETTI = ['#174d3d', '#e6a05c', '#1f6f8b', '#c8553d', '#6a4c9c', '#f2d16b'];

// Confetti that starts at the middle of `anchor` and falls away. Returns a function that stops it.
export function burst(anchor, { count = 44, colors = CONFETTI, power = 1 } = {}) {
  anchor.dataset.fx = 'burst';
  if (reducedMotion() || !anchor.isConnected) return () => {};
  const box = anchor.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * ratio;
  canvas.height = innerHeight * ratio;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.testid = 'fx-burst';
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:60';
  document.body.append(canvas);
  const g = canvas.getContext('2d');
  g.scale(ratio, ratio);
  const x0 = box.left + box.width / 2;
  const y0 = box.top + box.height / 2;
  const bits = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
    const speed = (4 + Math.random() * 7) * power;
    return { x: x0, y: y0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 5 + Math.random() * 6, spin: Math.random() * 6, turn: (Math.random() - 0.5) * 0.5, color: colors[i % colors.length] };
  });
  const started = performance.now();
  let frame = 0;
  const stop = () => { cancelAnimationFrame(frame); canvas.remove(); };
  const draw = (now) => {
    const age = (now - started) / 1300;
    if (age >= 1 || !canvas.isConnected) { stop(); return; }
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalAlpha = age < 0.7 ? 1 : 1 - (age - 0.7) / 0.3;
    for (const b of bits) {
      b.vy += 0.32;
      b.vx *= 0.985;
      b.x += b.vx;
      b.y += b.vy;
      b.spin += b.turn;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.spin);
      g.fillStyle = b.color;
      g.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66);
      g.restore();
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return stop;
}

// Moves the text of `el` from the number it shows to `to`. The final value is recorded at once in
// data-value, so reading the element never depends on where the animation is. A new count on the same
// element stops the one before, so a fast run of changes always ends on the last value.
const counting = new WeakMap();
export function countTo(el, to, { from = null, ms = 650, format = (v) => String(v) } = {}) {
  cancelAnimationFrame(counting.get(el) ?? 0);
  counting.delete(el);
  const start = from ?? Number(el.dataset.shown ?? el.dataset.value);
  el.dataset.value = String(to);
  if (reducedMotion() || !Number.isFinite(start) || !Number.isFinite(to) || start === to || ms <= 0) {
    el.textContent = format(to);
    el.dataset.shown = String(to);
    return () => {};
  }
  const began = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - began) / ms);
    const v = t >= 1 ? to : start + (to - start) * (1 - (1 - t) ** 3);
    el.textContent = format(v);
    el.dataset.shown = String(v);
    if (t < 1 && el.isConnected) counting.set(el, requestAnimationFrame(step));
    else counting.delete(el);
  };
  counting.set(el, requestAnimationFrame(step));
  return () => { cancelAnimationFrame(counting.get(el) ?? 0); counting.delete(el); el.textContent = format(to); el.dataset.shown = String(to); };
}

export function shake(el) {
  el.dataset.fx = 'shake';
  if (reducedMotion() || !el.animate) return;
  el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 340, easing: 'ease-out' });
}

export function pop(el) {
  el.dataset.fx = 'pop';
  if (reducedMotion() || !el.animate) return;
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.09)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' });
}
