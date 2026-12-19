'use strict';
/* The fast pages: stops Roblox's own page before it loads and shows the one the engine draws. */

BX.pages = (() => {
  const { x, call, out, text, settings, shelf } = BX;
  if (!x) return null;

  const API = 'https://apis.roblox.com/';
  const session = crypto.randomUUID();
  let off = false;
  let main;
  let view = 0; // changes on every navigation, so late replies are ignored

  /** Which fast page a URL maps to, or null to leave it to Roblox. */
  function route(url) {
    if (off || !settings.fast || url.searchParams.get('bx') === 'off') return null;
    const path = url.pathname.replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/)/i, '').replace(/\/+$/, '').toLowerCase();
    const q = new Map([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
    const where = { device: q.get('device') || 'computer', country: q.get('country') || 'all' };
    if (path === '/discover' && q.get('keyword')?.trim()) return { kind: 'search', q: q.get('keyword').trim() };
    if (path === '/charts' || path === '/discover') return { kind: 'charts', ...where };
    if (settings.start === 'rustblocks' && (path === '/home' || path === '')) return { kind: 'charts', home: true, ...where };
    const m = /^\/charts\/([a-z0-9_-]+)$/.exec(path);
    return m && { kind: 'chart', id: m[1], ...where };
  }

  const SHELL = `
<div class="bx-app bx-ui">
  <header class="bar">
    <a class="logo" data-go data-tilt=".6" href="/charts" aria-label="Rust Blocks charts"><svg viewBox="0 0 24 24"><path class="a" d="M6.200 2 22 6.200 17.800 22 2 17.800z"/><path class="b" d="m10.400 9 4.600 1.200-1.200 4.600-4.600-1.200z"/></svg><span>Rust Blocks</span></a>
    <nav>
      <a data-nav="charts" data-go data-tilt=".3" href="/charts">Charts</a>
      <a data-tilt=".3" href="/catalog">Marketplace</a>
      <a data-tilt=".3" href="https://create.roblox.com/">Create</a>
      <a data-tilt=".3" href="/upgrades/robux?ctx=navpopover">Robux</a>
    </nav>
    <form class="find" role="search"><svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.500"/><path d="m10.500 10.500 3.500 3.500"/></svg><input name="q" type="search" placeholder="Search experiences" aria-label="Search experiences" autocomplete="off"></form>
    <div class="acct"></div>
  </header>
  <main id="bx-main" tabindex="-1"></main>
  <footer><a data-off href="#">Open this page in Roblox's own design</a>${BX.SUPPORT_PASSES.length ? ' <button type="button" class="give" data-tilt=".4" data-give>Support the creator</button>' : ''}</footer>
</div>
<aside class="drawer bx-ui" id="bx-drawer" aria-label="Customize" inert>
  <header><h2>Customize</h2><button type="button" class="ar" data-close data-tilt=".5" aria-label="Close"><svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg></button></header>
  <div class="opts">
    <fieldset><legend>Menu</legend><div class="seg" data-set="nav"><button type="button" value="left">Left</button><button type="button" value="top">Top</button><button type="button" value="right">Right</button></div></fieldset>
    <fieldset><legend>Top five list</legend><div class="seg" data-set="hero"><button type="button" value="left">Left</button><button type="button" value="right">Right</button></div></fieldset>
    <fieldset><legend>Roblox home opens</legend><div class="seg" data-set="start"><button type="button" value="roblox">Roblox home</button><button type="button" value="rustblocks">This page</button></div></fieldset>
  </div>
  <h3>Sections</h3>
  <ol class="secs"></ol>
  <p class="hint">More switches, including bookmarks and animations, are behind the Rust Blocks button in your toolbar.</p>
</aside>`;

  function takeOver(r) {
    window.stop();
    const root = document.documentElement || document.appendChild(document.createElement('html'));
    const head = document.createElement('head');
    const title = document.createElement('title');
    title.textContent = 'Charts - Roblox';
    const view = document.createElement('meta');
    view.name = 'viewport';
    view.content = 'width=device-width, initial-scale=1';
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#ff7140" d="M6.2 2 22 6.2 17.8 22 2 17.8z"/><path fill="#0f1114" d="m10.4 9 4.600 1.200-1.200 4.600-4.600-1.200z"/></svg>');
    head.append(title, view, icon);
    const body = document.createElement('body');
    body.className = 'dark-theme bx-body';
    body.append(BX.fragment(SHELL));
    root.replaceChildren(head, body);
    root.classList.add('bx-fast');
    main = document.getElementById('bx-main');
    main.before(Object.assign(document.createElement('i'), { className: 'load' }));
    wire();
    show(r);
    account();
  }

  // ---- showing a page ----

  const busy = (on) => document.documentElement.classList.toggle('bx-busy', on);

  async function put(html, smooth) {
    const swap = () => {
      main.replaceChildren(BX.fragment(html));
      shelf.hydrate(main);
    };
    if (smooth) await BX.morph(swap);
    else swap();
    const tail = document.getElementById('bx-more');
    if (tail) tailSeen.observe(tail);
  }

  async function show(r, smooth) {
    const me = ++view;
    const mine = () => me === view;
    for (const a of document.querySelectorAll('.bar nav a')) {
      if (a.dataset.nav === 'charts' && r.kind !== 'search') a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.querySelector('.find input').value = r.q || '';
    token = '';
    busy(true);
    try {
      if (r.kind === 'charts') await charts(r, mine, smooth);
      else if (r.kind === 'chart') await chart(r, mine, smooth);
      else await search(r, mine, smooth);
    } catch (e) {
      if (mine()) fail(e);
    }
    if (mine()) busy(false);
  }

  function fail(e) {
    console.error('Rust Blocks:', e);
    const p = document.createElement('p');
    p.className = 'none';
    p.textContent = 'Roblox did not answer, so this page could not be drawn. ';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Try again';
    b.onclick = () => show(route(new URL(location)));
    p.append(b);
    main.replaceChildren(p);
  }

  const where = (r) => `sessionId=${session}&device=${encodeURIComponent(r.device)}&country=${encodeURIComponent(r.country)}`;
  const sortsUrl = (r, next = '') =>
    `${API}explore-api/v1/get-sorts?${where(r)}${next && '&sortsPageToken=' + encodeURIComponent(next)}`;

  let token = '';
  let current = null;

  async function charts(r, mine, smooth) {
    current = r;
    document.title = 'Charts - Roblox';
    // The last copy from this tab shows at once; newer numbers replace it.
    const key = `rustblocks:${r.device}:${r.country}`;
    let cached = null;
    try {
      cached = JSON.parse(sessionStorage.getItem(key));
    } catch {}
    call('set_layout', settings.layout);
    const draw = async (body, animate) => {
      if (call('load_sorts', body, 0) < 1) return false;
      token = out();
      await put(text('page_charts'), animate);
      shelf.wide().then(countUp).catch(() => {});
      return true;
    };
    let drawn = false;
    if (cached?.body) drawn = await draw(cached.body, smooth);
    else await put(text('page_skeleton', null, 1), smooth);
    if (!mine() || (drawn && Date.now() - cached.at < 60_000)) return void (mine() && shelf.refresh());

    const body = await shelf.get(sortsUrl(r));
    if (!mine()) return;
    // Do not redraw under someone who is already scrolling or in a menu.
    if (!drawn || (scrollY < 80 && !document.querySelector('.menu.open, .drawer.open'))) {
      main.classList.toggle('calm', drawn);
      if (!(await draw(body))) throw new Error('unexpected charts reply');
      requestAnimationFrame(() => main.classList.remove('calm'));
    }
    try {
      sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), body }));
    } catch {}
    shelf.refresh();
  }

  async function chart(r, mine, smooth) {
    await put(text('page_skeleton', null, 0), smooth);
    const body = await shelf.get(`${API}explore-api/v1/get-sort-content?${where(r)}&sortId=${r.id}`);
    if (!mine()) return;
    if (call('load_chart', body) < 1) return original(); // a kind of chart we do not draw, such as songs
    await put(text('page_chart'));
    document.title = `${main.querySelector('h1').textContent} - Roblox`;
  }

  const searchUrl = (q, next = '') =>
    `${API}search-api/omni-search?searchQuery=${encodeURIComponent(q)}&pageToken=${encodeURIComponent(next)}&sessionId=${session}&pageType=all`;

  async function search(r, mine, smooth) {
    current = r;
    document.title = `${r.q} - Roblox`;
    await put(text('page_skeleton', null, 0), smooth);
    const body = await shelf.get(searchUrl(r.q));
    if (!mine()) return;
    call('set_query', r.q);
    if (call('load_search', body) < 0) throw new Error('unexpected search reply');
    token = out();
    await put(text('page_search', null, 0));
  }

  // The next page of charts or results, as the end comes into view.
  let loading = false;
  const tailSeen = new IntersectionObserver(
    async ([e]) => {
      if (!e.isIntersecting || !token || loading) return;
      loading = true;
      const me = view;
      const next = token;
      token = '';
      try {
        if (current.kind === 'search') {
          const had = main.querySelectorAll('.card').length;
          const body = await shelf.get(searchUrl(current.q, next));
          if (me === view) {
            call('load_search', body);
            token = out();
            main.querySelector('.grid').append(BX.fragment(text('page_search', null, had)));
          }
        } else {
          const body = await shelf.get(sortsUrl(current, next));
          if (me === view) {
            const had = call('load_sorts', '{"sorts":[]}', 1);
            call('load_sorts', body, 1);
            token = out();
            document.getElementById('bx-shelves').append(BX.fragment(text('page_shelves', null, had)));
            if (drawer().classList.contains('open')) sections();
          }
        }
        if (me === view) shelf.hydrate(main);
      } catch (err) {
        console.warn('Rust Blocks: could not load more.', err.message);
      }
      loading = false;
      const tail = document.getElementById('bx-more');
      if (tail && token) {
        tailSeen.unobserve(tail);
        tailSeen.observe(tail);
      }
    },
    { rootMargin: '900px' },
  );

  // ---- account ----

  async function account() {
    const box = document.querySelector('.acct');
    try {
      const me = await shelf.get('https://users.roblox.com/v1/users/authenticated');
      call('load_user', me);
      box.replaceChildren(BX.fragment(text('page_account')));
      shelf.headshot(JSON.parse(me).id).catch(() => {});
    } catch {
      call('load_user', 'null');
      box.replaceChildren(BX.fragment(text('page_account')));
    }
  }

  // ---- moving around ----

  function original(url = new URL(location)) {
    off = true;
    url.searchParams.set('bx', 'off');
    location.assign(url);
  }
  function go(href) {
    const url = new URL(href, location.href);
    const r = route(url);
    if (!r) return location.assign(url);
    history.pushState(null, '', url);
    scrollTo(0, 0);
    show(r, true);
  }

  function countUp() {
    const b = main.querySelector('.slide.on [data-count]');
    if (!b) return;
    const to = +b.dataset.count;
    // Springs work in plain floats, so count in thousandths of the target.
    BX.motion.glide(0, 1000, (v, done) => {
      b.textContent = text('format_count', null, done ? to : Math.max(0, Math.min(1, v / 1000)) * to);
    });
  }
  function pick(i) {
    const now = main.querySelector('.slide.on');
    if (!now || now.dataset.slide === String(i)) return;
    for (const el of main.querySelectorAll('.slide, .pod')) {
      const on = (el.dataset.slide ?? el.dataset.pod) === String(i);
      el.classList.toggle('on', on);
      if (el.dataset.slide) {
        el.toggleAttribute('aria-hidden', !on);
        if (!on) el.setAttribute('aria-hidden', 'true');
        el.tabIndex = on ? 0 : -1;
      }
    }
    countUp();
  }

  function menu(m, open) {
    m.classList.toggle('open', open);
    m.querySelector('.ml').inert = !open;
    m.querySelector('.mb').setAttribute('aria-expanded', String(open));
  }
  const closeMenus = (but) => {
    for (const m of document.querySelectorAll('.menu.open')) if (m !== but) menu(m, false);
  };

  // ---- customizing the home page ----

  const drawer = () => document.getElementById('bx-drawer');
  function openDrawer(open, refocus = true) {
    const d = drawer();
    if (open) {
      sections();
      segments();
    }
    d.classList.toggle('open', open);
    document.documentElement.classList.toggle('bx-drawn', open);
    d.inert = !open;
    if (refocus) (open ? d.querySelector('[data-close]') : main.querySelector('[data-customize]'))?.focus();
  }
  const sections = () => drawer().querySelector('.secs').replaceChildren(BX.fragment(text('page_customize')));
  function segments() {
    for (const s of drawer().querySelectorAll('.seg')) {
      for (const b of s.children) b.setAttribute('aria-pressed', String(b.value === settings[s.dataset.set]));
    }
  }
  function saveLayout(items) {
    const layout = items.map((li) => (li.querySelector('input').checked ? '' : '-') + li.dataset.sec).join('\n');
    BX.save({ layout });
  }

  BX.onSettings((c) => {
    if (!main) return;
    if (c.has('layout') || c.has('bookmarks')) {
      call('set_layout', settings.layout);
      if (main.querySelector('#bx-shelves')) {
        const open = drawer().classList.contains('open');
        BX.morph(() => {
          main.classList.add('calm');
          main.replaceChildren(BX.fragment(text('page_charts')));
          if (open) sections();
          shelf.hydrate(main);
          const tail = document.getElementById('bx-more');
          if (tail) tailSeen.observe(tail);
          setTimeout(() => main.classList.remove('calm'), 50);
        }).then(() => shelf.wide()).catch(() => {});
      }
    }
    segments();
  });

  function wire() {
    addEventListener('popstate', () => {
      const r = route(new URL(location));
      if (r) show(r, true);
      else location.reload();
    });
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (BX.wasLost(e)) {
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('a, button, label, input');
        el?.focus();
        if (el && !el.contains(t)) return el.click();
      }
      const hit = (s) => t.closest(s);
      const m = hit('.menu');
      closeMenus(m);
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      let el;
      if (hit('.mb') && m) menu(m, !m.classList.contains('open'));
      else if ((el = hit('[data-opt]'))) {
        const url = new URL('/charts', location);
        url.searchParams.set('device', current.device);
        url.searchParams.set('country', current.country);
        url.searchParams.set(m.dataset.filter, el.dataset.opt);
        go(url);
      } else if ((el = hit('[data-pod]'))) pick(el.dataset.pod);
      else if (hit('[data-customize]')) openDrawer(true);
      else if (hit('[data-close]')) openDrawer(false);
      else if ((el = hit('.seg button'))) {
        const key = el.parentElement.dataset.set;
        BX.morph(() => void BX.save({ [key]: el.value }));
      } else if ((el = hit('[data-move]'))) {
        const items = [...drawer().querySelectorAll('[data-sec]')];
        const i = items.indexOf(el.closest('[data-sec]'));
        const j = i + +el.dataset.move;
        [items[i], items[j]] = [items[j], items[i]];
        saveLayout(items);
      } else if (hit('[data-off]')) {
        e.preventDefault();
        original();
      } else if ((el = hit('a[data-go]'))) {
        e.preventDefault();
        go(el.href);
      } else if (drawer().classList.contains('open') && !hit('#bx-drawer, dialog') && t.isConnected && t !== document.documentElement) openDrawer(false, false);
    });
    document.addEventListener('change', (e) => {
      if (e.target.closest('.secs')) saveLayout([...drawer().querySelectorAll('[data-sec]')]);
    });
    document.addEventListener('submit', (e) => {
      if (!e.target.matches('.find')) return;
      e.preventDefault();
      const q = e.target.q.value.trim();
      if (q) go('/discover/?Keyword=' + encodeURIComponent(q));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenus();
        if (drawer().classList.contains('open')) openDrawer(false);
      } else if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) {
        e.preventDefault();
        document.querySelector('.find input').focus();
      }
    });
  }

  const first = window === top && route(new URL(location));
  if (first) takeOver(first);
  return { active: !!first };
})();
