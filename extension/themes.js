'use strict';
/* The theme part of the settings page: choose, make, share and publish themes. */

(() => {
  if (!BX.x) return;
  const $ = (id) => document.getElementById(id);
  const form = $('maker');
  const FIELDS = ['name', 'author', 'bg', 'panel', 'text', 'accent', 'round'];
  const PREFIX = 'RB1.';
  const READABLE = 4.5;

  // Color pickers close a toolbar popup, so making a theme happens in a full tab.
  const popup = !!browser.extension?.getViews?.({ type: 'popup' }).includes(window);

  const t = (name, bg, panel, text, accent, round = 100) => JSON.stringify({ name, author: '', bg, panel, text, accent, round });
  const BUILT_IN = [
    '',
    t('Sky', '#0d1218', '#151d26', '#eef5fb', '#5cb8ff'),
    t('Mint', '#0c1311', '#14201c', '#edf7f2', '#4fdfa4'),
    t('Graphite', '#121212', '#1d1d1d', '#f2f2f2', '#f2f2f2', 40),
    t('Daylight', '#f4f6f8', '#ffffff', '#16191d', '#d6431a'),
    t('Bubblegum', '#2a1030', '#3b1a43', '#ffeefb', '#ff7ad1', 170),
  ];

  let mine = [];
  let community = [];

  function swatch(json, removable) {
    const p = BX.palette(json || BX.DEFAULT_THEME);
    if (!p) return '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.setAttribute('aria-pressed', String(BX.settings.theme === json));
    for (const k in p.vars) b.style.setProperty(k, p.vars[k]);
    const name = document.createElement('b');
    name.textContent = p.theme.name;
    const by = document.createElement('small');
    by.textContent = p.theme.author ? `by ${p.theme.author}` : '';
    const dot = document.createElement('i');
    b.append(dot, name, by);
    b.onclick = () => BX.save({ theme: json });
    if (!removable) return b;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'remove';
    x.textContent = '×';
    x.setAttribute('aria-label', `Delete ${p.theme.name}`);
    x.onclick = () => {
      store(mine.filter((m) => m !== json));
      if (BX.settings.theme === json) BX.save({ theme: '' });
    };
    const wrap = document.createElement('div');
    wrap.className = 'own';
    wrap.append(b, x);
    return wrap;
  }
  function list() {
    $('built').replaceChildren(...BUILT_IN.map((j) => swatch(j && BX.palette(j).json)));
    $('mine').replaceChildren(...mine.map((j) => swatch(j, true)));
    $('mine').previousElementSibling.hidden = !mine.length;
    $('community').replaceChildren(...community.map((j) => swatch(j)));
  }
  function store(next) {
    mine = [...new Set(next)];
    browser.storage.local.set({ themes: mine });
    list();
  }

  // ---- making ----

  const read = () => JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, f === 'round' ? +form[f].value : form[f].value])));
  function fill(json) {
    const { theme } = BX.palette(json || BX.DEFAULT_THEME);
    for (const f of FIELDS) form[f].value = theme[f];
    preview();
  }
  function preview() {
    const p = BX.palette(read());
    for (const k in p.vars) $('preview').style.setProperty(k, p.vars[k]);
    $('p-name').textContent = p.theme.name;
    const good = p.contrast >= READABLE;
    $('legible').textContent = good
      ? 'Text is easy to read on these colors.'
      : 'Text is hard to read on these colors. Move the text color further from the background and panels.';
    $('legible').classList.toggle('bad', !good);
    $('publish').disabled = !good;
    return p;
  }

  function code(json) {
    let s = '';
    for (const b of new TextEncoder().encode(json)) s += String.fromCharCode(b);
    return PREFIX + btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }
  function decode(text) {
    try {
      const raw = text.trim();
      if (!raw.startsWith(PREFIX) || raw.length > 2000) return null;
      const s = atob(raw.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
      return BX.palette(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))));
    } catch {
      return null;
    }
  }
  const say = (m) => ($('t-said').textContent = m);

  form.addEventListener('input', preview);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { json, theme } = preview();
    store([json, ...mine.filter((m) => JSON.parse(m).name !== theme.name)]);
    BX.save({ theme: json });
    say(`Saved and using ${theme.name}.`);
  });
  $('copy').onclick = async () => {
    const c = code(preview().json);
    try {
      await navigator.clipboard.writeText(c);
      say('Code copied. Anyone with Rust Blocks can paste it here.');
    } catch {
      $('code').value = c;
      $('code').select();
      say('Copy the code from the box below.');
    }
  };
  $('add').onclick = () => {
    const p = decode($('code').value);
    if (!p) return say('That is not a Rust Blocks theme code.');
    store([p.json, ...mine]);
    BX.save({ theme: p.json });
    fill(p.json);
    $('code').value = '';
    say(`Added ${p.theme.name}.`);
  };

  // ---- publishing: themes are small files in the project's GitHub repository ----

  const repo = BX.THEME_REPO;
  $('publish').hidden = !repo;
  $('publish').onclick = () => {
    const { json, theme } = preview();
    const file = theme.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme';
    // GitHub opens its editor with the file filled in; the player reviews and sends it.
    const url = new URL(`https://github.com/${repo}/new/main/themes`);
    url.searchParams.set('filename', `${file}.json`);
    url.searchParams.set('value', JSON.stringify(JSON.parse(json), null, 2) + '\n');
    open(url, '_blank', 'noopener');
  };
  $('browse').hidden = !repo;
  $('browse').onclick = async () => {
    say('Loading community themes…');
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/themes`);
      // 404 only means the themes folder is still empty.
      if (!r.ok && r.status !== 404) throw new Error(r.status);
      const files = (r.ok ? await r.json() : []).filter((f) => f.name.endsWith('.json') && f.size < 2000).slice(0, 100);
      const all = await Promise.all(files.map((f) =>
        fetch(`https://raw.githubusercontent.com/${repo}/main/themes/${encodeURIComponent(f.name)}`)
          .then((r) => (r.ok ? r.text() : '')).catch(() => '')));
      // The engine refuses anything that is not a plain, valid theme.
      community = all.map((j) => BX.palette(j)).filter((p) => p && p.contrast >= READABLE).map((p) => p.json);
      list();
      say(community.length ? '' : 'No community themes yet. Yours could be the first.');
    } catch {
      say('Could not reach GitHub. Try again in a moment.');
    }
  };

  $('make').onclick = () => {
    if (popup) return void browser.tabs.create({ url: 'settings.html#maker' }).then(() => close());
    form.hidden = !form.hidden;
    if (!form.hidden) form.scrollIntoView({ behavior: BX.moving() ? 'smooth' : 'auto', block: 'start' });
  };

  form.hidden = popup || location.hash !== '#maker';
  BX.onSettings(list);
  BX.ready.then((s) => {
    mine = (Array.isArray(s.themes) ? s.themes : []).map((j) => BX.palette(j)?.json).filter(Boolean);
    list();
    fill(BX.settings.theme);
  });
})();
