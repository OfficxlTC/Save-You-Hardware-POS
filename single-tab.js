/* Single-tab guard: one active tab per app and browser profile. */
(() => {
  'use strict';
  const appName = document.currentScript?.dataset.appName || 'POS';
  const key = 'swy-single-tab:' + location.origin + location.pathname;
  const token = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();
  const staleAfter = 8000;
  const heartbeatEvery = 2000;
  let heartbeat = null;
  let blocked = false;

  const readLock = () => {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (_) { return null; }
  };
  const writeLock = () => {
    localStorage.setItem(key, JSON.stringify({ token, seen: Date.now() }));
  };
  const showBlocked = () => {
    if (blocked) return;
    blocked = true;
    if (heartbeat) clearInterval(heartbeat);
    document.documentElement.innerHTML = '';
    const head = document.createElement('head');
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1';
    const title = document.createElement('title');
    title.textContent = appName + ' already running';
    head.append(meta, title);
    const body = document.createElement('body');
    body.style.cssText = 'margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f7fc;font-family:Arial,sans-serif;color:#172033;padding:24px;box-sizing:border-box';
    const panel = document.createElement('main');
    panel.style.cssText = 'max-width:420px;width:100%;box-sizing:border-box;background:#fff;border:1px solid #dce4f0;border-radius:18px;padding:34px 28px;text-align:center;box-shadow:0 16px 48px rgba(20,45,90,.12)';
    const heading = document.createElement('h1');
    heading.textContent = appName + ' is already running';
    heading.style.cssText = 'font-size:24px;margin:0 0 12px;color:#073da8';
    const message = document.createElement('p');
    message.textContent = 'Please use the already open tab. Close it before opening this app in another tab.';
    message.style.cssText = 'line-height:1.6;color:#526078;margin:0 0 24px';
    const button = document.createElement('button');
    button.textContent = 'Check again';
    button.style.cssText = 'border:0;border-radius:10px;background:#073da8;color:white;font-weight:700;padding:12px 22px;font-size:15px;cursor:pointer';
    button.addEventListener('click', () => location.reload());
    panel.append(heading, message, button);
    body.append(panel);
    document.documentElement.append(head, body);
  };

  const existing = readLock();
  if (existing && existing.token !== token && Date.now() - Number(existing.seen || 0) < staleAfter) {
    showBlocked();
    return;
  }

  writeLock();
  window.addEventListener('storage', event => {
    if (event.key !== key || !event.newValue) return;
    try {
      const other = JSON.parse(event.newValue);
      if (other.token !== token && Date.now() - Number(other.seen || 0) < staleAfter) showBlocked();
    } catch (_) {}
  });
  heartbeat = setInterval(() => {
    const current = readLock();
    if (current && current.token !== token) {
      showBlocked();
      return;
    }
    writeLock();
  }, heartbeatEvery);

  const release = () => {
    const current = readLock();
    if (current && current.token === token) localStorage.removeItem(key);
    if (heartbeat) clearInterval(heartbeat);
  };
  window.addEventListener('pagehide', release, { once: true });
  window.addEventListener('beforeunload', release, { once: true });
})();