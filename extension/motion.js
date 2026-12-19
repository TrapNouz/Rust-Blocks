'use strict';
/* Connects pointer events to the Rust spring engine. Runs on every Roblox page. */

BX.motion = (() => {
  const { x } = BX;
  if (!x) return null;

  // Roblox's own controls get a gentle spring; ours say how strongly they tilt.
  const NATIVE =
    'button, [role="button"], .btn-primary-md, .btn-secondary-md, .btn-growth-md, .btn-control-md, ' +
    '.nav-menu-title, .rbx-tab-heading, .game-card-container, .item-card-container, .badge-row, ' +
    '.navbar-brand, .rbx-menu-item, .stack-row, .avatar-card-container, .see-all-link-icon, .topic';
  const PRESSABLE = 'a, button, [role="button"], input, select, summary, label, .card';

  const bound = new Map(); // element -> { slot, own }
  let frame = 0;
  let last = 0;
  let hover = [];

  function tick(now) {
    frame = 0;
    const live = x.motion_step(Math.min(0.05, (now - last) / 1000));
    last = now;
    const pos = new Float32Array(x.memory.buffer, x.motion_pos(), 96 * 4);
    for (const [el, b] of bound) {
      const done = !x.motion_in_use(b.slot);
      const i = b.slot * 4;
      if (b.each) {
        b.each(pos[i], done);
      } else if (b.own) {
        el.style.transform = done
          ? ''
          : `perspective(700px) translateY(${pos[i + 3]}px) rotateX(${pos[i]}deg) rotateY(${pos[i + 1]}deg) scale(${pos[i + 2]})`;
      } else {
        // `scale` stacks with whatever transform the site already uses.
        el.style.scale = done ? '' : pos[i + 2];
      }
      if (done) bound.delete(el);
      else if (b.own !== undefined && !el.isConnected) {
        x.motion_free(b.slot);
        bound.delete(el);
      }
    }
    if (live) run();
  }
  function run() {
    if (frame) return;
    const now = performance.now();
    if (now - last > 100) last = now - 16;
    frame = requestAnimationFrame(tick);
  }

  function bind(el) {
    let b = bound.get(el);
    if (b) return b;
    const own = el.dataset.tilt !== undefined;
    const r = el.getBoundingClientRect();
    const k = own ? +el.dataset.tilt || 1 : Math.min(0.8, 110 / Math.max(r.width, r.height, 1));
    const slot = x.motion_tilt(k);
    if (slot < 0) return null;
    b = { slot, own };
    bound.set(el, b);
    return b;
  }

  /** Every element under the pointer that should react, innermost first. */
  function targets(node) {
    const list = [];
    for (let el = node; el && el.nodeType === 1; el = el.parentElement) {
      if (el.dataset.tilt !== undefined) list.push(el);
      else if (BX.settings.restyle && !el.closest('.bx-ui') && el.matches(NATIVE)) list.push(el);
      if (list.length === 2) break;
    }
    return list;
  }

  addEventListener('pointerover', (e) => {
    if (!BX.moving() || e.pointerType === 'touch') return;
    const now = targets(e.target);
    for (const el of hover) {
      if (!now.includes(el) && bound.has(el)) x.motion_leave(bound.get(el).slot);
    }
    hover = now;
    for (const el of now) bind(el);
    run();
  }, { passive: true, capture: true });

  document.documentElement?.addEventListener('pointerleave', () => {
    for (const el of hover) if (bound.has(el)) x.motion_leave(bound.get(el).slot);
    hover = [];
    run();
  });

  addEventListener('pointermove', (e) => {
    if (!hover.length) return;
    for (const el of hover) {
      const b = bound.get(el);
      if (!b) continue;
      const r = el.getBoundingClientRect();
      x.motion_pointer(b.slot, ((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    }
    run();
  }, { passive: true });

  /** A ring that opens from the exact point of the click. */
  function ring(px, py, strong) {
    const el = document.createElement('bx-ring');
    el.style.left = px + 'px';
    el.style.top = py + 'px';
    document.documentElement.append(el);
    el.animate(
      [
        { transform: 'translate(-50%,-50%) scale(.1)', opacity: strong ? 0.9 : 0.4 },
        { transform: `translate(-50%,-50%) scale(${strong ? 1 : 0.55})`, opacity: 0 },
      ],
      { duration: strong ? 520 : 380, easing: 'cubic-bezier(.16,1,.3,1)' },
    ).onfinish = () => el.remove();
  }

  let pressed = null;
  addEventListener('pointerdown', (e) => {
    if (!BX.moving() || !(e.target instanceof Element)) return;
    ring(e.clientX, e.clientY, !!e.target.closest(PRESSABLE));
    const el = targets(e.target)[0];
    const b = el && bind(el);
    if (b) {
      x.motion_press(b.slot, 1);
      pressed = el;
      run();
    }
  }, { passive: true, capture: true });

  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, (e) => {
      const b = pressed && bound.get(pressed);
      if (b) {
        x.motion_press(b.slot, 0);
        if (e.pointerType === 'touch' || !hover.includes(pressed)) x.motion_leave(b.slot);
        run();
      }
      pressed = null;
    }, { passive: true, capture: true });
  }

  // Leaving for another page: the old one settles back while the new one loads.
  // Nothing is delayed; the browser keeps showing this page until the next is ready.
  addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element && e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || (to.pathname === location.pathname && to.search === location.search)) return;
    leave();
  });
  function leave() {
    document.documentElement.classList.add('bx-leaving');
    setTimeout(arrive, 8000);
  }
  function arrive() {
    document.documentElement.classList.remove('bx-leaving');
  }
  addEventListener('pageshow', arrive);

  /** Springs a number from one value to another, calling `each` every frame. */
  function glide(from, to, each) {
    if (!BX.moving()) return each(to, true), () => {};
    const slot = x.motion_glide(from, to);
    if (slot < 0) return each(to, true), () => {};
    const key = { slot };
    bound.set(key, { slot, each });
    run();
    return () => {
      if (bound.delete(key)) x.motion_free(slot);
    };
  }

  return { glide, leave, arrive };
})();
