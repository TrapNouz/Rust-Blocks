'use strict';
/* The support panel: buy one of the creator's game passes without leaving the page.

   This spends Robux, so:
   - nothing is sent until the buyer has seen the price and pressed a second, separate button;
   - only real clicks count, never ones made by a script on the page;
   - the price shown is sent along, and Roblox refuses the sale if it has changed;
   - a purchase request is never repeated unless Roblox has plainly not processed it. */

BX.support = (() => {
  const { shelf, SUPPORT_PASSES } = BX;
  if (!shelf || !SUPPORT_PASSES.length) return null;

  const PASS = 'https://apis.roblox.com/game-passes/v1/game-passes/';
  const n = (v) => v.toLocaleString('en-US');
  let box = null;
  let paying = false;

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids);
    return e;
  }
  function button(label, cls, act) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.dataset.tilt = '.35';
    b.addEventListener('click', (e) => e.isTrusted && act(e));
    return b;
  }
  const say = (...parts) => el('p', 'say', ...parts);
  const passPage = (id) => Object.assign(el('a', '', 'the pass page'), { href: `/game-pass/${id}/-`, target: '_blank' });

  async function open() {
    if (box?.open) return;
    box?.remove();
    const body = el('div', 'body', el('i', 's'), el('i', 's'));
    const close = button('Close', 'btn ghost', () => paying || box.close());
    box = el('dialog', 'bx-ui give-box', el('h2', '', 'Support Rust Blocks'),
      say('Buying a pass sends Robux to the creator. Every feature stays free either way.'), body, close);
    box.addEventListener('cancel', (e) => paying && e.preventDefault());
    box.addEventListener('click', (e) => e.target === box && !paying && box.close());
    document.body.append(box);
    box.showModal();

    const [me, ...passes] = await Promise.all([
      wallet(),
      ...SUPPORT_PASSES.map((id) => shelf.get(`${PASS}${id}/product-info`).then(JSON.parse).catch(() => null)),
    ]);
    const sale = passes.filter((p) => p?.IsForSale && p.PriceInRobux > 0 && p.ProductId);
    if (!sale.length) return body.replaceChildren(say('No pass is for sale right now. Thank you for looking!'));
    body.replaceChildren(...sale.map((p, i) => row(p, me, i)));
    icons(sale.map((p) => p.TargetId));
  }

  /** Who is signed in and what they have, or null when signed out. */
  async function wallet() {
    try {
      const { id } = JSON.parse(await shelf.get('https://users.roblox.com/v1/users/authenticated'));
      const { robux } = JSON.parse(await shelf.get(`https://economy.roblox.com/v1/users/${id}/currency`));
      return { id, robux };
    } catch {
      return null;
    }
  }

  async function icons(ids) {
    try {
      const { data } = JSON.parse(await shelf.get(
        `https://thumbnails.roblox.com/v1/game-passes?gamePassIds=${ids}&size=150x150&format=Webp&isCircular=false`));
      for (const d of data) {
        const img = box.querySelector(`img[data-pass="${+d.targetId}"]`);
        if (img && d.imageUrl?.startsWith('https://')) img.src = d.imageUrl;
      }
    } catch {}
  }

  function row(p, me, i) {
    const img = el('img');
    img.alt = '';
    img.dataset.pass = p.TargetId;
    const act = el('div', 'act');
    const pass = el('div', 'pass', img, el('div', 'what', el('b', '', p.Name), el('span', '', `${n(p.PriceInRobux)} Robux`)), act);
    pass.style.setProperty('--i', i);

    function offer() {
      pass.classList.remove('sure');
      if (!me) {
        const a = el('a', 'btn', 'Log in to buy');
        a.href = '/login?returnUrl=' + encodeURIComponent(location.href);
        act.replaceChildren(a);
      } else if (me.robux < p.PriceInRobux) {
        act.replaceChildren(el('span', 'short', `You have ${n(me.robux)} Robux`));
      } else {
        act.replaceChildren(button('Buy', 'btn', confirm));
      }
    }
    function confirm() {
      pass.classList.add('sure');
      const yes = button(`Buy for ${n(p.PriceInRobux)} Robux`, 'btn', pay);
      const no = button('Cancel', 'btn ghost', offer);
      act.replaceChildren(say(`You have ${n(me.robux)} Robux and will have ${n(me.robux - p.PriceInRobux)} left.`), yes, no);
      no.focus(); // so a stray second Enter does not buy
    }
    async function pay() {
      if (paying) return;
      paying = true;
      act.replaceChildren(say('Buying…'));
      const r = await purchase(p);
      paying = false;
      if (r.done) {
        me.robux -= p.PriceInRobux;
        act.replaceChildren(say('Thank you! The pass is yours.'));
        pass.classList.add('done');
      } else if (r.owned) {
        act.replaceChildren(say('You already own this pass. Thank you!'));
      } else if (r.unknown) {
        // It may have gone through, so do not offer the button again.
        act.replaceChildren(say('No clear answer came back. Check your Roblox transactions before trying again.'));
      } else {
        act.replaceChildren(say(`${r.why} No Robux were spent. You can also use `, passPage(p.TargetId), '.'));
      }
    }
    offer();
    return pass;
  }

  async function purchase(p) {
    const send = (token) =>
      shelf.pageFetch(`${PASS}${p.ProductId}/purchase`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token && { 'X-CSRF-TOKEN': token }) },
        body: JSON.stringify({ expectedPrice: p.PriceInRobux }),
      });
    try {
      let r = await send();
      // Roblox answers the first request with a token and does nothing else; the second one counts.
      const token = r.status === 403 && r.headers.get('x-csrf-token');
      if (token) r = await send(token);
      if (r.headers.get('rblx-challenge-id')) return { why: 'Roblox wants to verify it is you first.' };
      if (r.status >= 500) return { unknown: true };
      const a = JSON.parse((await r.text()) || '{}');
      if (a.purchased === true) return { done: true };
      if (/own/i.test(a.reason || '')) return { owned: true };
      if (!r.ok || a.purchased === false) return { why: 'Roblox did not accept the purchase.' };
      return { unknown: true };
    } catch {
      return { unknown: true };
    }
  }

  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-give]')) {
      e.preventDefault();
      open();
    }
  });
  // The settings popup opens the panel through this address.
  const viaLink = () => {
    if (location.hash !== '#rust-blocks-support') return;
    history.replaceState(history.state, '', location.pathname + location.search);
    open();
  };
  addEventListener('hashchange', viaLink);
  if (document.body) viaLink();
  else document.addEventListener('DOMContentLoaded', viaLink);

  return { open };
})();
