import { appendFile, rename, rm, stat } from 'node:fs/promises'
import { DENY_HEADERS, DIAG_FILE, MAX_BODY_BYTES, MAX_DIAG_BYTES } from './constants.js'
import { isLoopbackAddress } from '../engine/mirror.js'

export class BodyTooLargeError extends Error {
  constructor() {
    super(`request body exceeds ${MAX_BODY_BYTES} bytes`)
    this.name = 'BodyTooLargeError'
    this.statusCode = 413
  }
}

export function sendJson(res, code, body, headers = {}) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...headers })
  res.end(JSON.stringify(body))
}

export function deny(res, error) {
  return sendJson(res, 403, { ok: false, error }, DENY_HEADERS)
}

export function isLoopbackHost(host) {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(String(host ?? ''))
}

export function createAdmit(getOrigin) {
  function dshOrigin() {
    try {
      const raw = getOrigin?.()
      return raw ? new URL(raw).origin : null
    } catch {
      return null
    }
  }

  return function admit(req, res) {
    const remote = req.socket?.remoteAddress
    if (remote && !isLoopbackAddress(remote)) { deny(res, 'forbidden: non-loopback peer'); return false }
    const host = String(req.headers.host ?? '')
    if (!isLoopbackHost(host)) { deny(res, 'forbidden: host'); return false }
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin' && site !== 'none') { deny(res, 'forbidden: site'); return false }
    const origin = req.headers.origin
    if (origin) {
      let originOrigin = null
      try { originOrigin = new URL(origin).origin } catch { }
      const sameOrigin = originOrigin === `http://${host}` || originOrigin === `https://${host}`
      const advertised = originOrigin && originOrigin === dshOrigin()
      const originIsSame = Boolean(originOrigin && (sameOrigin || advertised))
      if (!originIsSame) { deny(res, 'forbidden: origin'); return false }
    }
    return true
  }
}

export async function readBody(req) {
  const chunks = []
  let size = 0
  let tooLarge = false
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > MAX_BODY_BYTES) {
      tooLarge = true
      continue
    }
    if (!tooLarge) chunks.push(buf)
  }
  if (tooLarge) throw new BodyTooLargeError()
  if (chunks.length === 0) return {}
  const body = Buffer.concat(chunks).toString('utf8')
  try {
    const parsed = JSON.parse(body)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export async function appendDiag(file, line) {
  try {
    try {
      const info = await stat(file)
      if (info.size > MAX_DIAG_BYTES) {
        await rm(`${file}.1`, { force: true }).catch(() => { })
        await rename(file, `${file}.1`).catch(() => { })
      }
    } catch { }
    await appendFile(file, line, 'utf8')
  } catch { }
}

export function createDiag(file = DIAG_FILE) {
  return function diag(line) {
    void appendDiag(file, `[${new Date().toISOString()}] ${line}\n`)
  }
}

export function engineReadyPayload(s) {
  return s.state === 'ready'
    ? { ok: true, state: s.state }
    : {
        ok: false,
        code: 'startFailed',
        state: s.state,
        errorCode: s.errorCode || null,
        phase: s.phase || null,
        error: s.error || 'Magpie engine did not become ready',
        update: s.update || null,
        logPath: s.logPath || null,
      }
}
