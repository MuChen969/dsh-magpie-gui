import { MAX_MIRROR_LENGTH } from './constants.js'

export function validateMirror(input) {
  if (input == null) return { ok: true, value: '' }
  if (typeof input !== 'string') return { ok: false, error: 'mirror must be a string' }
  const raw = input.trim()
  if (!raw) return { ok: true, value: '' }
  if (raw.length > MAX_MIRROR_LENGTH) return { ok: false, error: `mirror URL is longer than ${MAX_MIRROR_LENGTH} characters` }
  try {
    let s
    if (/^https?:\/\//i.test(raw)) {
      s = raw
    } else {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return { ok: false, error: 'mirror must use https://' }
      s = `https://${raw}`
    }
    const u = new URL(s)
    if (u.protocol !== 'https:') return { ok: false, error: 'mirror must use https://' }
    if (u.username || u.password) return { ok: false, error: 'mirror URL must not contain credentials' }
    if (u.search || u.hash) return { ok: false, error: 'mirror URL must not contain a query string or fragment' }
    if (u.hostname.endsWith('.')) return { ok: false, error: 'mirror host must not end with a dot' }
    const host = u.hostname.toLowerCase()
    const isIpv4 = /^\d+(\.\d+){3}$/.test(host)
    const isIpv6 = host.startsWith('[') || host.includes(':')
    if (isIpv4 || isIpv6) return { ok: false, error: 'mirror host must be a public domain name, not an IP address' }
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
      return { ok: false, error: 'mirror host must be a public domain name' }
    }
    const labels = host.split('.')
    if (labels.includes('localhost')) return { ok: false, error: 'mirror host must be a public domain name' }
    for (const label of labels) {
      if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-') || !/^[a-z0-9-]+$/.test(label)) {
        return { ok: false, error: 'mirror host is not a valid domain name' }
      }
    }
    if (/^\d+$/.test(labels[labels.length - 1] ?? '')) return { ok: false, error: 'mirror host must be a public domain name' }
    if (!host.includes('.')) return { ok: false, error: 'mirror host must be a fully qualified public domain name' }
    const canonical = `${u.protocol}//${u.host}${u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '') + '/'}`
    return { ok: true, value: canonical }
  } catch {
    return { ok: false, error: 'mirror is not a valid URL' }
  }
}

export function normalizeMirror(input) {
  const result = validateMirror(input)
  return result.ok ? result.value : ''
}

export function applyMirror(url, mirror) {
  const prefix = normalizeMirror(mirror)
  if (!prefix) return url
  if (url.startsWith('https://github.com/') || url.startsWith('https://api.github.com/')) {
    return prefix + url
  }
  return url
}

export async function assertMirrorHostPublic(mirrorUrl) {
  let host
  try {
    host = new URL(mirrorUrl).hostname
  } catch {
    return { ok: false, reason: 'mirror is not a URL' }
  }
  if (!host) return { ok: false, reason: 'mirror URL has no host' }
  let addresses
  try {
    const { lookup } = await import('node:dns/promises')
    addresses = await lookup(host, { all: true })
  } catch (error) {
    return { ok: false, reason: `mirror host ${host} could not be resolved: ${String(error?.message ?? error)}` }
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: false, reason: `mirror host ${host} resolved to no addresses` }
  }
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      return { ok: false, reason: `mirror host ${host} resolves to non-public address ${entry.address}` }
    }
  }
  return { ok: true, addresses: addresses.map((entry) => ({ address: entry.address, family: entry.family })) }
}

function parseIpv4(value) {
  const text = String(value ?? '')
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return null
  const parts = text.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.some((part) => part < 0 || part > 255)) return null
  return parts
}

function parseIpv6(value) {
  let text = String(value ?? '').toLowerCase()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const zone = text.indexOf('%')
  if (zone >= 0) text = text.slice(0, zone)
  if (!text.includes(':')) return null
  const tail = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (tail) {
    const v4 = parseIpv4(tail[2])
    if (!v4) return null
    text = `${tail[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest]
  const hextets = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? Number.parseInt(group, 16) : Number.NaN))
  if (hextets.length !== 8 || hextets.some((part) => !Number.isFinite(part))) return null
  return hextets
}

function embeddedIpv4(high, low) {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff].join('.')
}

function isIpv4Mapped(h) {
  return h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff
}

export function isPrivateAddress(address) {
  const value = String(address ?? '').trim()
  if (!value) return true
  if (value.includes(':')) {
    const h = parseIpv6(value)
    if (!h) return true
    const allZero = h.every((part) => part === 0)
    if (allZero) return true
    if (h.slice(0, 7).every((part) => part === 0) && h[7] === 1) return true
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && (h[5] === 0 || isIpv4Mapped(h))) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((part) => part === 0)) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0x2002) {
      return isPrivateAddress(embeddedIpv4(h[1], h[2]))
    }
    if (h[0] === 0x2001 && h[1] === 0) return true
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return true
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) return true
    if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0) return true
    if (h[0] === 0x3fff && (h[1] & 0xf000) === 0) return true
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true
    if ((h[0] & 0xfe00) === 0xfc00) return true
    if ((h[0] & 0xffc0) === 0xfe80) return true
    if ((h[0] & 0xffc0) === 0xfec0) return true
    if ((h[0] & 0xff00) === 0xff00) return true
    return (h[0] & 0xe000) !== 0x2000
  }
  const parts = parseIpv4(value)
  if (!parts) return true
  const [a, b, c] = parts
  if (a === 0 || a === 127) return true
  if (a === 10) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 192 && b === 88 && c === 99) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

export function isLoopbackAddress(address) {
  const value = String(address ?? '').trim().toLowerCase()
  if (!value) return false
  if (!value.includes(':')) {
    const parts = parseIpv4(value)
    return Boolean(parts && parts[0] === 127)
  }
  const h = parseIpv6(value)
  if (!h) return false
  if (h.slice(0, 7).every((part) => part === 0) && h[7] === 1) return true
  if (isIpv4Mapped(h)) {
    return (h[6] >> 8) === 127
  }
  return false
}
