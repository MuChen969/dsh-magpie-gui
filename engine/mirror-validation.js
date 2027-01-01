import { MAX_MIRROR_LENGTH } from './engine-constants.js'
import { isPrivateAddress, isLoopbackAddress } from './ip-address-validation.js'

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

export { isPrivateAddress, isLoopbackAddress }
