'use strict';
/* The toolbar popup, also opened as a full tab from the add-ons page. */

const { settings } = BX;

function show() {
  BX.wear();
  document.documentElement.classList.toggle('bx-still', !BX.moving());
  for (const i of document.querySelectorAll('input[data-key]')) i.checked = settings[i.dataset.key];
  for (const s of document.querySelectorAll('.seg')) {
    for (const b of s.children) b.setAttribute('aria-pressed', String(b.value === settings[s.dataset.key]));
  }
}

document.addEventListener('change', (e) => {
  const key = e.target.dataset.key;
  if (key) BX.save({ [key]: e.target.checked });
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg button');
  if (b) BX.save({ [b.parentElement.dataset.key]: b.value });
});
document.getElementById('reset').addEventListener('click', async () => {
  // Bookmarks are stored separately and are left alone.
  await browser.storage.local.remove('settings');
  document.getElementById('said').textContent = 'Settings reset. Bookmarks kept.';
});

if (BX.SUPPORT_PASSES.length) {
  Object.assign(document.getElementById('give'), { href: 'https://www.roblox.com/charts#rust-blocks-support', hidden: false });
}

BX.onSettings(show);
BX.ready.then(show);
show();
browser.runtime.sendMessage('blocked').then((n) => {
  if (n) document.getElementById('blocked').textContent = `Skips analytics requests. ${n} blocked since the browser started`;
}).catch(() => {});
