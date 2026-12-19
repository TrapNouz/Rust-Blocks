'use strict';
/* Drops tracking requests made by roblox.com. The engine decides which ones those are. */

let blocked = 0;

// Only these addresses are ever routed here, so every other request stays at full speed.
const WATCH = [
  '*://ecsv2.roblox.com/*',
  '*://metrics.roblox.com/v1/csp/*',
  '*://*.sentry.io/*',
  '*://*.google-analytics.com/*',
  '*://*.googletagmanager.com/*',
  '*://*.scorecardresearch.com/*',
  '*://*.doubleclick.net/*',
  '*://analytics.tiktok.com/*',
  '*://*.sc-static.net/*',
  '*://tr.snapchat.com/*',
];

function fromRoblox(d) {
  try {
    const host = new URL(d.documentUrl || d.originUrl).hostname;
    return host === 'roblox.com' || host.endsWith('.roblox.com');
  } catch {
    return false;
  }
}

if (BX.x) {
  browser.webRequest.onBeforeRequest.addListener(
    (d) => {
      if (!BX.settings.block || d.type === 'main_frame' || !fromRoblox(d)) return {};
      if (!BX.call('is_tracker', d.url)) return {};
      blocked++;
      return { cancel: true };
    },
    { urls: WATCH },
    ['blocking'],
  );
}

browser.runtime.onMessage.addListener((m) => {
  if (m === 'blocked') return Promise.resolve(blocked);
});
