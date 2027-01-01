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
