'use strict';
/* Roblox's own pages: switches the new look on and adds the bookmark buttons. */

(() => {
  const { x, settings, shelf, text } = BX;
  if (!x) return;
  const root = document.documentElement;
  const fast = BX.pages.active;

  // Another extension's full theme wins over ours, or the two would fight.
  const themed = () => root.classList.contains('rovalra-theme-2016');
  const restyled = () => settings.restyle && !themed();

  let scheme = 'dark';
  function dress() {
    root.classList.toggle('bx', !fast && restyled());
    root.classList.toggle('bx-still', !BX.moving());
    root.dataset.bxNav = settings.nav;
    root.dataset.bxHero = settings.hero;
    scheme = BX.wear();
    if (fast) {
      document.body?.classList.toggle('dark-theme', scheme === 'dark');
      document.body?.classList.toggle('light-theme', scheme === 'light');
    } else shade();
  }

  // Roblox ships complete dark and light palettes behind one class each, so use
  // the one that suits the theme. The page's original class is remembered so turning the new look off puts it back. Changes by
  // others are respected after a few tries, so two extensions cannot loop.
  let was = null;
  let tries = 0;
  function shade() {
    const b = document.body;
    if (!b) return;
    if (restyled()) {
      const need = `${scheme}-theme`;
      const other = scheme === 'dark' ? 'light-theme' : 'dark-theme';
      if (b.classList.contains(other) && tries++ < 5) {
        was ??= other;
        b.classList.replace(other, need);
      }
    } else if (was) {
      b.classList.remove('dark-theme', 'light-theme');
      b.classList.add(was);
      was = null;
    }
  }

  dress();
  BX.onSettings((c) => {
    tries = 0;
    dress();
    if (!fast && c.has('bookmarks')) {
      for (const el of document.querySelectorAll('.bx-mark, #bx-marks')) el.remove();
      scan();
    }
  });
  new MutationObserver(() => {
    if (root.classList.contains('bx') === themed()) dress();
  }).observe(root, { attributes: true, attributeFilter: ['class'] });
  if (fast) return;

  const ICON = '<svg viewBox="0 0 16 16"><path d="M4 2.500h8v11l-4-3-4 3z"/></svg>';
  function button(uid, place, name, wide) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = wide ? 'bx-mark wide' : 'bx-mark';
    b.dataset.bm = uid;
    b.dataset.place = place;
    b.dataset.name = name;
    b.setAttribute('aria-pressed', String(!!x.is_marked(+uid)));
    b.setAttribute('aria-label', `Bookmark ${name}`);
    b.title = 'Bookmark in Rust Blocks';
    b.append(BX.fragment(ICON));
    if (wide) b.append(Object.assign(document.createElement('span'), { className: 'lbl' }));
    return b;
  }

  function scan() {
    if (!settings.bookmarks) return;
    for (const a of document.querySelectorAll('a.game-card-link[id]:not([data-bx])')) {
      a.dataset.bx = '';
      const place = /\/games\/(\d+)/.exec(a.href)?.[1];
      const name = a.querySelector('.game-card-name')?.textContent.trim();
      const host = a.closest('.game-card-container');
      if (!place || !name || !host || !/^\d+$/.test(a.id)) continue;
      host.classList.add('bx-host');
      host.append(button(a.id, place, name));
    }
    const meta = document.getElementById('game-detail-meta-data');
    const title = document.querySelector('#game-detail-page .game-title-container');
    if (meta && title && !title.querySelector('.bx-mark')) {
      const { universeId, rootPlaceId, placeId } = meta.dataset;
      const name = title.querySelector('.game-name')?.textContent.trim();
      if (universeId && name) title.append(button(universeId, rootPlaceId || placeId, name, true));
    }
    const home = /^(\/[a-z-]{2,5})?\/home\/?$/.test(location.pathname) && document.getElementById('content');
    if (home && !document.getElementById('bx-marks')) {
      const box = document.createElement('div');
      box.id = 'bx-marks';
      box.className = 'bx-ui';
      box.append(BX.fragment(text('page_marks')));
      home.prepend(box);
      shelf.hydrate(box);
      shelf.refresh();
    }
  }

  // Roblox's pages change constantly, so look at most once per frame.
  let queued = false;
  const watch = new MutationObserver(() => {
    shade();
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  });
  watch.observe(root, { childList: true, subtree: true });
})();
