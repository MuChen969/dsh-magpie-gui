export function browserBridge(mount) {
  return `(() => {
const prefix = ${JSON.stringify(mount)};
const APPEARANCE = ${JSON.stringify('dsh-magpie:appearance')};
let latestAppearance = null;
const applyAppearance = data => {
  if (!data || data.channel !== APPEARANCE) return;
  latestAppearance = data;
  if (document.body && (data.theme === 'dark' || data.theme === 'light')) {
    document.body.toggleAttribute('data-ds-dark-theme', data.theme === 'dark');
    document.documentElement.style.colorScheme = data.theme;
  }
  if (typeof data.locale === 'string' && data.locale) {
    document.documentElement.lang = data.locale;
  }
};
try {
window.addEventListener('message', event => {
  if (event.source !== window.parent) return;
  applyAppearance(event.data);
});
window.addEventListener('DOMContentLoaded', () => applyAppearance(latestAppearance));
try { window.parent.postMessage({ channel: APPEARANCE + ':ready' }, '*'); } catch {}
} catch {}

const rewrite = value => {
  if (typeof value !== 'string' && !(value instanceof URL)) return value;
  const text = String(value);
  if (/^(#|data:|blob:|mailto:|javascript:)/i.test(text)) return value;
  let url; try { url = new URL(text, location.href); } catch { return value; }
  if (url.origin !== location.origin) return value;
  if (url.pathname.startsWith(prefix)) return url.pathname + url.search + url.hash;
  if (url.pathname.startsWith('/api/')) return prefix + url.pathname + url.search + url.hash;
  if (url.pathname === '/' || url.pathname === '/index.html') return prefix + '/';
  return value;
};
const origFetch = window.fetch;
// Reload only once the engine is back instead of a fixed delay that can race a slow restart.
const reloadWhenEngineReady = () => {
  const startedAt = Date.now();
  let sawNotReady = false;
  const poll = () => {
    origFetch.call(window, location.origin + '/api/dsh-magpie/status', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(response => response.json())
      .then(data => {
        const state = data && data.state;
        if (state && state !== 'ready') sawNotReady = true;
        const elapsed = Date.now() - startedAt;
        // The engine reports stopped/starting for the whole restart; a ready after 1.5s
        // means the restart finished even if no poll caught the non-ready window.
        const reload = (state === 'ready' && (sawNotReady || elapsed >= 1500)) || state === 'error' || elapsed >= 60000;
        if (reload) { try { location.reload(); } catch { } return; }
        setTimeout(poll, 500);
      })
      .catch(() => setTimeout(poll, 500));
  };
  setTimeout(poll, 500);
};
window.fetch = function(input, init) {
  let target = '';
  try {
    if (typeof input === 'string') { input = rewrite(input); target = input; }
    else if (input instanceof URL) { input = new URL(rewrite(input.href), location.href); target = input.href; }
    else if (input instanceof Request) { const u = rewrite(input.url); if (u !== input.url) input = new Request(new URL(u, location.href), input); target = input.url; }
  } catch { }
  const result = origFetch.call(this, input, init);
  try {
    // The proxy restarts Magpie after a pending data-folder move; reload the embedded UI once it is back.
    if (target.indexOf('/api/datafolder/move') >= 0 || target.indexOf('/api/datafolder/home') >= 0) {
      result.then(response => {
        if (response && response.ok && response.headers.get('x-dsh-magpie-restart') === '1') {
          reloadWhenEngineReady();
        }
      }).catch(() => { });
    }
  } catch { }
  return result;
};
try { const XO = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function(m, u, ...r) { return XO.call(this, m, rewrite(u), ...r); }; } catch {}
for (const name of ['EventSource', 'WebSocket']) {
  try {
    const Orig = window[name];
    if (!Orig) continue;
    window[name] = new Proxy(Orig, { construct(Target, args) { args[0] = rewrite(args[0]); return Reflect.construct(Target, args); } });
  } catch {}
}
for (const [T, p] of [[HTMLScriptElement,'src'],[HTMLLinkElement,'href'],[HTMLImageElement,'src'],[HTMLIFrameElement,'src'],[HTMLAnchorElement,'href'],[HTMLFormElement,'action'],[HTMLSourceElement,'src'],[HTMLMediaElement,'src'],[HTMLVideoElement,'poster'],[HTMLObjectElement,'data']]) {
  try { const d = Object.getOwnPropertyDescriptor(T.prototype, p); if (d?.set) Object.defineProperty(T.prototype, p, {...d, set(v) { d.set.call(this, rewrite(v)); }}); } catch {}
}
for (const name of ['pushState', 'replaceState']) {
  try { const orig = history[name]; history[name] = function (s, t, u) { return orig.call(this, s, t, u == null ? u : rewrite(u)); }; } catch {}
}
const openWindow = window.open;
// DSH Desktop intercepts window.open for http(s) URLs, opens them in the system browser and denies the in-app window.
// Magpie's web mode treats a null return as a popup blocker and shows a misleading "browser blocked" notice, so hand it
// a harmless window-like handle in that case. Normal browsers keep the native result so real popup blocks stay visible.
const ELECTRON_HOST = /Electron/i.test(navigator.userAgent || '');
try {
  window.open = function (u, ...a) {
    const target = rewrite(u);
    let w = null;
    try { w = openWindow.call(this, target, ...a); } catch { }
    if (w) return w;
    if (ELECTRON_HOST && /^https?:/i.test(String(target))) {
      let href = String(target);
      return {
        get closed() { return false; },
        opener: null,
        get location() { return { href, assign(v) { href = String(v); }, replace(v) { href = String(v); }, toString() { return href; } }; },
        focus() {}, blur() {}, close() {}, postMessage() {},
      };
    }
    return w;
  };
} catch {}
const sa = Element.prototype.setAttribute;
Element.prototype.setAttribute = function(n, v) { return sa.call(this, n, /^(src|href|action|poster|data)$/i.test(n) ? rewrite(v) : v); };
try {
  const beacon = navigator.sendBeacon;
  if (beacon) navigator.sendBeacon = function(u, d) { return beacon.call(navigator, rewrite(u), d); };
} catch {}
try {
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function() {
    if (!this.getAttribute('action')) this.setAttribute('action', prefix + '/');
    return submit.call(this);
  };
  const requestSubmit = HTMLFormElement.prototype.requestSubmit;
  if (requestSubmit) {
    HTMLFormElement.prototype.requestSubmit = function(...a) {
      if (!this.getAttribute('action')) this.setAttribute('action', prefix + '/');
      return requestSubmit.apply(this, a);
    };
  }
} catch {}
try {
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    if (this.hasAttribute('href')) this.setAttribute('href', rewrite(this.getAttribute('href')));
    return click.call(this);
  };
} catch {}
})();`
}
