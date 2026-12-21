// In-site takeover shell adapted from Sendelta Helper by RaincatSky (CC BY 4.0).
(() => {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; position: fixed; inset: clamp(70px, 21vh, 180px) 0 auto auto; z-index: 2147483645; --rail-bg:#fff; --rail-ink:#182d2a; --rail-line:#d8e2de; --rail-tint:#e7f1ff; --rail-primary:#0676e7; }
    [hidden] { display: none !important; }
    nav { display: grid; gap: 4px; }
    nav a, button { box-sizing: border-box; display: grid; place-items: center; width: 46px; min-height: 44px; border: 1px solid var(--rail-line); border-right: 0; border-radius: 10px 0 0 10px; background: var(--rail-bg); color: var(--rail-ink); text-decoration: none; font: 600 13px system-ui, sans-serif; cursor: pointer; box-shadow: 0 1px 5px #18284518; }
    nav a:hover, button:hover, button[aria-expanded=true] { background: var(--rail-tint); color: var(--rail-primary); }
    :focus-visible { outline: 3px solid var(--rail-primary); outline-offset: -3px; }
    nav a, button { transition: background-color 120ms ease-out, color 120ms ease-out; }
    iframe { position: absolute; right: 52px; top: 0; width: min(580px, calc(100vw - 62px)); height: min(76dvh, 840px); border: 1px solid var(--rail-line); border-radius: 16px; background: var(--rail-bg); box-shadow: 0 8px 32px #18284538; opacity: 0; transform: translateX(8px); visibility: hidden; pointer-events: none; transition: opacity 120ms ease-in, transform 120ms ease-in, visibility 0s 120ms; }
    iframe[data-open] { opacity: 1; transform: none; visibility: visible; pointer-events: auto; transition: opacity 180ms ease-out, transform 180ms cubic-bezier(.2,.75,.3,1), visibility 0s; }
    iframe[data-mode="takeover"] { position: fixed; inset: 0; right: 0; top: 0; width: 100vw; height: 100vh; max-width: none; border: 0; border-radius: 0; box-shadow: none; opacity: 1; transform: none; visibility: visible; pointer-events: auto; background: #f4f6fa; z-index: 2147483646; }
    :host([data-takeover="true"]) nav { display: none; }
    @media (prefers-color-scheme: dark) { :host { --rail-bg:#1c2925; --rail-ink:#e9f3ed; --rail-line:#415b50; --rail-tint:#2b4438; --rail-primary:#9cdec1; } }
    @media (max-height: 500px) { :host { top: 8px; } iframe { height: calc(100dvh - 20px); } }
    @media (prefers-reduced-motion: reduce) { *, iframe[data-open], iframe[data-mode="takeover"] { transition: none !important; transform: none !important; } }
  `;
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Assosar 助手');
  for (const [text, hash] of [['任务', '#!/task/list'], ['日程', '#!/schedule'], ['成绩', '#!/realtime/list']]) {
    const link = document.createElement('a');
    link.href = `/Home${hash}`;
    link.textContent = text;
    nav.append(link);
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = '作业';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'sendelta-sorted-tasks');
  nav.append(toggle);
  const frame = document.createElement('iframe');
  frame.id = 'sendelta-sorted-tasks';
  frame.title = 'Assosar 作业工作台';
  frame.inert = true;
  frame.setAttribute('aria-hidden', 'true');
  const workspace = chrome.runtime.getURL('workspace.html');
  const extensionOrigin = `chrome-extension://${chrome.runtime.id}`;

  // Keep the native-page flag inside the fragment so no custom query parameter
  // is sent to the school WAF. sessionStorage keeps it across reloads in this tab.
  const hash=location.hash.replace(/^#/,'');
  const hashQuery=hash.includes('?')?hash.slice(hash.indexOf('?')+1):hash;
  const native=hashQuery.startsWith('!')?false:new URLSearchParams(hashQuery).get('assosarNative')==='1';
  try{
    if(native)sessionStorage.setItem('assosarNative','1');
    var original=native||sessionStorage.getItem('assosarNative')==='1';
  }catch{
    var original=false;
  }
  let frameReady = false;
  function syncView() {
    if (!frameReady) return;
    const key = routeKey();
    const view = key.includes('realtime') ? 'scores' : key.includes('attendance') ? 'attendance'
      : key.includes('disk') ? 'cloud' : key.includes('schedule') ? 'schedule' : 'home';
    frame.contentWindow?.postMessage({ type: 'assosar:view', view }, extensionOrigin);
  }
  let active = false;
  let currentKey = '';
  let exitedKey = '';
  const TAKEOVER_HASH = /^#!\/(?:task\/list|schedule|realtime\/list|attendance|exam\/list)(?:[?#]|$)/;
  const TAKEOVER_PATH = /^\/newstu\/(?:attendance|disk|assessment)(?:\/|$)/i;

  function routeKey() {
    const path = location.pathname;
    if (path.toLowerCase() === '/home' && TAKEOVER_HASH.test(location.hash)) {
      return location.hash.split('?')[0].replace(/\/+$/, '');
    }
    if (TAKEOVER_PATH.test(path)) return path.replace(/\/+$/, '');
    return '';
  }

  function setPageInert(value) {
    if (!document.body) return;
    document.body.inert = value;
    if (value) document.body.setAttribute('aria-hidden', 'true');
    else document.body.removeAttribute('aria-hidden');
  }

  function enter(key) {
    if (active) return;
    active = true;
    currentKey = key;
    if (!frame.hasAttribute('src')) frame.src = `${workspace}#takeover`;
    frame.inert = false;
    frame.removeAttribute('aria-hidden');
    frame.dataset.open = '';
    frame.dataset.mode = 'takeover';
    host.dataset.takeover = 'true';
    toggle.setAttribute('aria-expanded', 'true');
    setPageInert(true);
    try { if (frame.contentWindow) frame.contentWindow.focus(); } catch { /* cross-origin focus is best-effort */ }
  }

  function close(focus = false, manual = false) {
    if (!active && !frame.hasAttribute('data-open')) return;
    if (manual) exitedKey = routeKey();
    active = false;
    delete frame.dataset.open;
    delete frame.dataset.mode;
    frame.inert = true;
    frame.setAttribute('aria-hidden', 'true');
    host.dataset.takeover = 'false';
    toggle.setAttribute('aria-expanded', 'false');
    setPageInert(false);
    if (focus && !toggle.hidden) toggle.focus();
  }

  function syncRoute() {
    const key = routeKey();
    const changed = key !== currentKey;
    if (changed) {
      currentKey = key;
      if (exitedKey && exitedKey !== key) exitedKey = '';
    }
    if (!key) {
      if (active) close(false, false);
      toggle.hidden = true;
      return;
    }
    toggle.hidden = false;
    toggle.textContent = '学习空间';
    if (exitedKey === key || (original && !active) || /exam|assessment/i.test(key)) {
      if (active) close(false, false);
      return;
    }
    enter(key);
    if (changed) syncView();
  }

  toggle.addEventListener('click', () => {
    const key = routeKey();
    if (!key) return;
    if (active) return close(true, true);
    exitedKey = '';
    enter(key);
    syncView();
  });
  window.addEventListener('message', event => {
    if (event.source === frame.contentWindow && event.origin === extensionOrigin && event.data === 'sendelta:close-panel') close(true, true);
  });
  root.addEventListener('keydown', event => { if (event.key === 'Escape' && active) close(true, true); });
  window.addEventListener('hashchange', syncRoute);
  window.addEventListener('popstate', syncRoute);
  frame.addEventListener('load', () => { frameReady = true; if (active) try { syncView(); frame.contentWindow.focus(); } catch { /* best-effort */ } });
  root.append(style, nav, frame);
  document.documentElement.append(host);
  syncRoute();
})();
