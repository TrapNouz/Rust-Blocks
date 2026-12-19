'use strict';
/* Your own bookmarks, thumbnails and shelves: the parts used on fast and original pages alike. */

BX.shelf = (() => {
  const { x, call, out, text, settings } = BX;
  if (!x) return null;

  // Requests go out as the page itself would send them, so Roblox applies the
  // signed-in user's own age and content settings to every reply.
  const pageFetch =
    typeof content !== 'undefined' && content.fetch ? content.fetch.bind(content) : fetch.bind(globalThis);
  async function get(url) {
    const r = await pageFetch(url, { credentials: 'include' });
    if (!r.ok) throw Object.assign(new Error(`${r.status} from ${new URL(url).host}`), { status: r.status });
    return r.text();
  }

  // ---- thumbnails: fetched in batches, only for what is about to be seen ----

  const THUMBS = 'https://thumbnails.roblox.com/v1/';
  const wanted = new Set();
  const tried = new Map();
  let timer = 0;

  function apply(attr) {
    for (const line of out().split('\n')) {
      const [id, url] = line.split('\t');
      if (url) for (const img of document.querySelectorAll(`img[${attr}="${id}"]`)) if (img.src !== url) img.src = url;
    }
  }
  async function flush() {
    timer = 0;
    const ids = [...wanted].slice(0, 100);
    ids.forEach((i) => wanted.delete(i));
    if (wanted.size) timer = setTimeout(flush, 0);
    try {
      const body = await get(
        `${THUMBS}games/icons?universeIds=${ids}&returnPolicy=PlaceHolder&size=256x256&format=Webp&isCircular=false`,
      );
      call('load_images', body, 0);
      apply('data-u');
    } catch (e) {
      console.warn('Rust Blocks: some thumbnails did not load.', e.message);
    }
    // Freshly changed thumbnails can be "pending" for a moment; ask once more.
    const missing = ids.filter((i) => document.querySelector(`img[data-u="${i}"]:not([src])`));
    for (const i of missing) {
      const n = (tried.get(i) || 0) + 1;
      tried.set(i, n);
      if (n < 3) setTimeout(() => want(i), 1500 * n);
    }
  }
  function want(id) {
    wanted.add(id);
    timer ||= setTimeout(flush, 0);
  }
  const near = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        near.unobserve(e.target);
        if (!e.target.src) want(e.target.dataset.u);
      }
    },
    { rootMargin: '300px 500px' },
  );
  const seen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          seen.unobserve(e.target);
        }
      }
    },
    { rootMargin: '0px 0px -40px' },
  );
  document.addEventListener('load', (e) => e.target.tagName === 'IMG' && e.target.classList.add('ok'), true);

  async function wide() {
    const ids = text('hero_ids');
    if (!ids) return;
    const body = await get(
      `${THUMBS}games/multiget/thumbnails?universeIds=${ids}&countPerUniverse=1&defaults=true&size=768x432&format=Webp&isCircular=false`,
    );
    call('load_images', body, 1);
    apply('data-w');
  }
  async function headshot(id) {
    call('load_images', await get(`${THUMBS}users/avatar-headshot?userIds=${id}&size=48x48&format=Webp&isCircular=false`), 2);
    apply('data-h');
  }

  // ---- shelves ----

  /** Wires up freshly inserted engine HTML. */
  function hydrate(root) {
    for (const img of root.querySelectorAll('img[data-u]:not([src])')) near.observe(img);
    for (const s of root.querySelectorAll('.rv:not(.in)')) seen.observe(s);
    for (const rail of root.querySelectorAll('.rail:not([data-on])')) {
      rail.dataset.on = '';
      rail.addEventListener('scroll', () => onRail(rail), { passive: true });
      requestAnimationFrame(() => onRail(rail));
    }
  }
  function onRail(rail) {
    const shelf = rail.closest('.shelf');
    if (!shelf) return;
    const max = rail.scrollWidth - rail.clientWidth;
    if (shelf.dataset.shelf !== 'marks' && rail.scrollLeft > max - 900) more(shelf, rail);
    const [back, next] = shelf.querySelectorAll('header .ar');
    back.disabled = rail.scrollLeft < 4;
    next.disabled = rail.scrollLeft > rail.scrollWidth - rail.clientWidth - 4;
  }
  function more(shelf, rail) {
    const html = text('page_shelf_more', shelf.dataset.shelf, rail.querySelectorAll('.card').length);
    if (!html) return;
    rail.append(BX.fragment(html));
    hydrate(rail);
  }

  let stopGlide = () => {};
  addEventListener('wheel', () => stopGlide(), { passive: true });
  addEventListener('click', (e) => {
    const b = e.target instanceof Element && e.target.closest('.bx-ui [data-dir]');
    if (!b) return;
    const rail = b.closest('.shelf').querySelector('.rail');
    const to = Math.max(
      0,
      Math.min(rail.scrollWidth - rail.clientWidth, rail.scrollLeft + b.dataset.dir * rail.clientWidth * 0.85),
    );
    stopGlide();
    stopGlide = BX.motion.glide(rail.scrollLeft, to, (v) => (rail.scrollLeft = v));
  });

  // ---- bookmarks ----

  let stored = '[]';
  const changed = new Set();
  function load(list) {
    stored = JSON.stringify(list || []);
    call('load_marks', stored);
    paint();
  }
  const enable = () => x.marks_enable(settings.bookmarks ? 1 : 0);
  enable();
  BX.onSettings((c) => c.has('bookmarks') && enable());
  BX.ready.then((s) => {
    load(s.marks);
    refresh();
  });
  browser.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.marks && JSON.stringify(c.marks.newValue || []) !== stored) load(c.marks.newValue);
  });

  /** Shows the current state on every bookmark button and the bookmark shelf. */
  function paint(fresh) {
    for (const b of document.querySelectorAll('[data-bm]')) {
      b.setAttribute('aria-pressed', String(!!x.is_marked(+b.dataset.bm)));
    }
    for (const old of document.querySelectorAll('.shelf[data-shelf="marks"]')) {
      const left = old.querySelector('.rail').scrollLeft;
      const now = BX.fragment(text('page_marks')).firstElementChild;
      if (!now) continue;
      now.classList.add('in', 'still');
      if (fresh) now.querySelector('.card')?.classList.add('new');
      old.replaceWith(now);
      hydrate(now);
      now.querySelector('.rail').scrollLeft = fresh ? 0 : left;
    }
    for (const f of changed) f();
  }

  /** Reads the list the engine just produced and stores it. */
  function keep(state) {
    if (state < 0) return;
    stored = out();
    const list = JSON.parse(stored);
    stored = JSON.stringify(list);
    browser.storage.local.set({ marks: list });
    paint(state === 1);
    if (state === 1) refresh();
  }

  // On capture, so neither the card link nor other extensions see this click.
  addEventListener('click', (e) => {
    const b = e.target instanceof Element && e.target.closest('[data-bm]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    b.classList.remove('pop');
    void b.offsetWidth; // restart the animation
    b.classList.add('pop');
    const d = b.dataset;
    keep(
      d.place
        ? call('toggle_mark_input', JSON.stringify({ universeId: +d.bm, rootPlaceId: +d.place, name: d.name }))
        : x.toggle_mark(+d.bm),
    );
  }, true);

  async function refresh() {
    const ids = text('mark_ids').split(',').filter(Boolean).slice(0, 50);
    if (!ids.length) return;
    const all = await Promise.allSettled([
      get(`https://games.roblox.com/v1/games?universeIds=${ids}`),
      get(`https://games.roblox.com/v1/games/votes?universeIds=${ids}`),
    ]);
    for (const r of all) if (r.status === 'fulfilled') call('refresh_marks', r.value);
    paint();
  }

  return { get, pageFetch, wide, headshot, hydrate, refresh, onMarks: (f) => changed.add(f) };
})();
