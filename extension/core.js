'use strict';
/* Loads the Rust engine and the settings. Shared by the pages and the background script. */

var BX = (() => {
  // Ids of the creator's game passes offered in the support panel.
  // The support buttons are hidden while this is empty.
  const SUPPORT_PASSES = [2130549491];
  // GitHub repository holding community themes, as 'owner/name'.
  // Publishing and browsing are hidden while this is empty.
  const THEME_REPO = 'TrapNouz/Rust-Blocks';
  const DEFAULT_THEME =
    '{"name":"Ember","author":"","bg":"#0f1114","panel":"#181b20","text":"#f3f4f6","accent":"#ff7140","round":100}';

  const DEFAULTS = {
    restyle: true,      // new look on Roblox's own pages
    fast: true,         // Rust-drawn charts and search
    motion: 'system',   // 'system' | 'on' | 'off'
    bookmarks: true,
    block: true,        // drop tracking requests
    start: 'roblox',    // what /home shows: 'roblox' | 'rustblocks'
    nav: 'top',         // 'top' | 'left' | 'right'
    hero: 'right',      // which side the top-five list is on
    theme: '',          // a theme as JSON, or '' for the built-in one
    layout: '',         // home sections, one id per line, '-' when hidden
  };

  let x = null;
  if (typeof ENGINE_WASM === 'string') {
    try {
      const bytes = Uint8Array.from(atob(ENGINE_WASM), (c) => c.charCodeAt(0));
      x = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    } catch (e) {
      console.error('Rust Blocks: the engine did not start, leaving Roblox as it is.', e);
    }
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /** Runs an engine function, first passing it `text` if given. */
  function call(fn, text, ...args) {
    if (text != null) {
      const b = enc.encode(text);
      const p = x.input(b.length);
      new Uint8Array(x.memory.buffer, p, b.length).set(b);
    }
    return x[fn](...args);
  }
  const out = () => dec.decode(new Uint8Array(x.memory.buffer, x.out_ptr(), x.out_len()));
  /** Runs an engine function and returns the text it produced. */
  const text = (fn, input, ...args) => (call(fn, input, ...args), out());

  /** Known keys of the right type only: the localStorage copy is writable by the page. */
  function clean(o) {
    const r = {};
    for (const k in DEFAULTS) if (o && typeof o[k] === typeof DEFAULTS[k]) r[k] = o[k];
    return r;
  }

  // Storage is asynchronous, which would mean a flash of the old look on every
  // page. A copy in the site's localStorage is readable before first paint.
  const isPage = location.protocol.startsWith('http');
  const settings = { ...DEFAULTS };
  if (isPage) {
    try {
      Object.assign(settings, clean(JSON.parse(localStorage.getItem('rustblocks') || '{}')));
    } catch {}
  }

  const listeners = new Set();
  function accept(next) {
    const changed = Object.keys(DEFAULTS).filter((k) => k in next && next[k] !== settings[k]);
    Object.assign(settings, next);
    if (isPage) {
      try {
        localStorage.setItem('rustblocks', JSON.stringify(settings));
      } catch {}
    }
    if (changed.length) for (const f of listeners) f(new Set(changed));
  }

  const ready = browser.storage.local.get(['settings', 'marks', 'themes']).then((s) => {
    accept({ ...DEFAULTS, ...clean(s.settings) });
    return s;
  });
  browser.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.settings) accept({ ...DEFAULTS, ...clean(c.settings.newValue) });
  });

  function save(patch) {
    accept(patch);
    return browser.storage.local.set({ settings: { ...settings } });
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const moving = () => settings.motion === 'on' || (settings.motion === 'system' && !reduce.matches);

  /** Checks a theme and works out its palette, or returns null. */
  function palette(json) {
    if (!json || !x || !call('read_theme', json)) return null;
    const [clean, ...lines] = out().split('\n');
    const all = Object.fromEntries(lines.map((l) => l.split('\t')));
    const { scheme, contrast, ...vars } = all;
    return { json: clean, theme: JSON.parse(clean), vars, scheme, contrast: +contrast };
  }
  let worn = [];
  let scheme = 'dark';
  /** Puts the chosen theme on the page. Returns whether it is dark or light. */
  function wear() {
    const s = document.documentElement.style;
    for (const k of worn) s.removeProperty(k);
    const p = palette(settings.theme);
    worn = Object.keys(p?.vars || {});
    for (const k of worn) s.setProperty(k, p.vars[k]);
    scheme = p?.scheme || 'dark';
    s.setProperty('--bx-scheme', scheme);
    return scheme;
  }

  /** Parses engine HTML without running anything in it. */
  function fragment(html) {
    const f = document.createDocumentFragment();
    f.append(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
    return f;
  }

  /** Applies a DOM change, morphing between the two states where supported. */
  let morphing = null;
  // While a morph runs, presses land on the page root instead of the real target,
  // so end it at once and remember to pass that click on.
  let lostPress = false;
  addEventListener('pointerdown', () => {
    lostPress = !!morphing;
    morphing?.skipTransition();
  }, { capture: true, passive: true });
  function morph(change) {
    if (moving() && document.startViewTransition && document.visibilityState === 'visible') {
      const t = document.startViewTransition(change);
      t.ready.catch(() => {});
      morphing = t;
      t.finished.catch(() => {}).then(() => morphing === t && (morphing = null));
      return t.updateCallbackDone;
    }
    return Promise.resolve(change());
  }

  return {
    SUPPORT_PASSES, THEME_REPO, DEFAULT_THEME, x, call, out, text, settings, ready, save, moving, fragment, morph, palette, wear, wasLost: (e) => e.isTrusted && e.detail > 0 && lostPress,
    onSettings: (f) => listeners.add(f),
  };
})();
