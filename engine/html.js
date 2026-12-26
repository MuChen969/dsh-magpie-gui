export function proxiedCsp() {
  return `default-src 'self' 'unsafe-inline' data: blob: https: http://127.0.0.1:* http://localhost:* http://[::1]:*; `
    + `object-src 'none'; base-uri 'self'; `
    + `frame-ancestors 'self'; form-action 'self'`
}

const URL_ATTRIBUTES = new Set(['src', 'href', 'action', 'formaction', 'xlink:href', 'poster', 'data'])
const SRCSET_ATTRIBUTES = new Set(['srcset', 'imagesrcset'])
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title'])
const TAG_NAME_RE = /^<\s*([A-Za-z][A-Za-z0-9:-]*)/

function readTagName(tag) {
  const match = TAG_NAME_RE.exec(tag)
  return match ? match[1].toLowerCase() : ''
}

function rewriteRootRelative(value, mount) {
  return value.startsWith('/') && !value.startsWith('//') ? `${mount}${value}` : value
}

function rewriteSrcsetValue(value, mount) {
  return value.split(',').map((candidate) => {
    const match = candidate.match(/^(\s*)(\/(?!\/))(\S*)([\s\S]*)$/)
    return match ? `${match[1]}${mount}${match[2]}${match[3]}${match[4]}` : candidate
  }).join(',')
}

function rewriteStyleUrls(value, mount) {
  return value.replace(/url\(\s*(['"]?)\/(?!\/)([^)'"]*)\1\s*\)/gi, (_, quote, rest) => `url(${quote}${mount}/${rest}${quote})`)
}

function rewriteTagAttributes(tag, mount) {
  const name = readTagName(tag)
  if (!name) return tag
  const openEnd = TAG_NAME_RE.exec(tag)[0].length
  let out = tag.slice(0, openEnd)
  let i = openEnd
  const n = tag.length
  while (i < n) {
    const c = tag[i]
    if (c === '>') { out += tag.slice(i); break }
    if (/\s/.test(c) || c === '/' || c === '=') { out += c; i++; continue }
    let j = i
    while (j < n && !/[\s=/>]/.test(tag[j])) j++
    const lower = tag.slice(i, j).toLowerCase()
    let k = j
    while (k < n && /\s/.test(tag[k])) k++
    if (tag[k] !== '=') { out += tag.slice(i, j); i = j; continue }
    k++
    while (k < n && /\s/.test(tag[k])) k++
    const quote = tag[k] === '"' || tag[k] === "'" ? tag[k] : ''
    const valueStart = quote ? k + 1 : k
    let valueEnd
    let next
    if (quote) {
      const close = tag.indexOf(quote, valueStart)
      valueEnd = close < 0 ? n : close
      next = close < 0 ? n : close + 1
    } else {
      let e = valueStart
      while (e < n && !/[\s>]/.test(tag[e])) e++
      valueEnd = e
      next = e
    }
    const raw = tag.slice(valueStart, valueEnd)
    let rewritten = raw
    if (URL_ATTRIBUTES.has(lower)) rewritten = rewriteRootRelative(raw, mount)
    else if (SRCSET_ATTRIBUTES.has(lower)) rewritten = rewriteSrcsetValue(raw, mount)
    else if (lower === 'style') rewritten = rewriteStyleUrls(raw, mount)
    out += tag.slice(i, valueStart) + rewritten + (quote && valueEnd < n ? quote : '')
    i = next
  }
  return out
}

export function rewriteUpstreamHtmlPaths(html, mount) {
  const source = String(html ?? '')
  const n = source.length
  let out = ''
  let i = 0
  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt < 0) { out += source.slice(i); break }
    out += source.slice(i, lt)
    if (source.startsWith('<!--', lt)) {
      let stop
      if (source.startsWith('<!-->', lt)) stop = lt + 5
      else if (source.startsWith('<!--->', lt)) stop = lt + 6
      else {
        const normal = source.indexOf('-->', lt + 4)
        const bang = source.indexOf('--!>', lt + 4)
        let end = -1
        if (normal >= 0 && (bang < 0 || normal < bang)) end = normal + 3
        else if (bang >= 0) end = bang + 4
        stop = end < 0 ? n : end
      }
      out += source.slice(lt, stop)
      i = stop
      continue
    }
    if (!/[A-Za-z/!?]/.test(source[lt + 1] ?? '')) { out += '<'; i = lt + 1; continue }
    let j = lt + 1
    let quote = ''
    let prev = ''
    while (j < n) {
      const c = source[j]
      if (quote) { if (c === quote) quote = '' }
      else if ((c === '"' || c === "'") && prev === '=') quote = c
      else if (c === '>') break
      if (!/\s/.test(c)) prev = c
      j++
    }
    if (j >= n) { out += source.slice(lt); break }
    const rawTag = source.slice(lt, j + 1)
    out += rewriteTagAttributes(rawTag, mount)
    i = j + 1
    const tagName = readTagName(rawTag)
    if (RAW_TEXT_TAGS.has(tagName)) {
      const closeRe = new RegExp(`</${tagName}(?=[\\s/>])[^>]*>`, 'i')
      const match = closeRe.exec(source.slice(i))
      const end = match ? i + match.index : n
      const body = source.slice(i, end)
      out += tagName === 'style' ? rewriteStyleUrls(body, mount) : body
      i = end
    }
  }
  return out
}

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
window.fetch = function(input, init) {
  let target = '';
  try {
    if (typeof input === 'string') { input = rewrite(input); target = input; }
    else if (input instanceof Request) { const u = rewrite(input.url); if (u !== input.url) input = new Request(new URL(u, location.href), input); target = input.url; }
  } catch { }
  const result = origFetch.call(this, input, init);
  try {
    // The proxy restarts Magpie after a pending data-folder move; reload the embedded UI once it is back.
    if (target.indexOf('/api/datafolder/move') >= 0 || target.indexOf('/api/datafolder/home') >= 0) {
      result.then(response => {
        if (response && response.ok && response.headers.get('x-dsh-magpie-restart') === '1') {
          setTimeout(() => { try { location.reload() } catch { } }, 1800);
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
