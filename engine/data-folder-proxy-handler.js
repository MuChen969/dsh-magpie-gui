import { MAX_PROXY_BODY_BYTES, STRIPPED_UPSTREAM_HEADERS } from './engine-constants.js'
import { readLimitedText } from './shared-utilities.js'

export function isDataFolderAction(req, pathname) {
  return req.method === 'POST'
    && (pathname === '/api/datafolder/move' || pathname === '/api/datafolder/home')
}

async function readCurrentDataFolderView(fetchUpstream, s) {
  const headers = {
    origin: s.webBase,
    referer: `${s.webBase}/`,
    cookie: `magpie_web_${s.webPort}=${s.webKey}`,
    accept: 'application/json',
    'accept-encoding': 'identity',
  }
  const response = await fetchUpstream(`${s.webBase}/api/datafolder`, { method: 'GET', headers, redirect: 'manual' })
  if (!response.ok) return null
  try {
    return JSON.parse(await readLimitedText(response, MAX_PROXY_BODY_BYTES))
  } catch {
    return null
  }
}

// Returns { body, headers, cancelled } after invoking the host's native folder picker when needed.
export async function prepareDataFolderMove(s, req, pathname, headers, body, fetchUpstream, res) {
  if (pathname !== '/api/datafolder/move' || req.method !== 'POST' || !body || body.length === 0) {
    return { body, headers, cancelled: false }
  }
  let payload = null
  try { payload = JSON.parse(body.toString('utf8')) } catch { }
  const missingDir = payload && typeof payload === 'object' && !Array.isArray(payload)
    && (typeof payload.dir !== 'string' || !payload.dir.trim())
  if (!missingDir) return { body, headers, cancelled: false }
  const picked = typeof s.pickHostFolder === 'function' ? await s.pickHostFolder() : null
  if (picked === '') {
    // Cancelling the native picker should simply dismiss Magpie's confirmation, not show an error.
    let view = null
    try { view = await readCurrentDataFolderView(fetchUpstream, s) } catch { }
    if (view) {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ restart: false, view }))
      return { body, headers, cancelled: true }
    }
    return { body, headers, cancelled: false }
  }
  if (typeof picked === 'string' && picked) {
    payload.dir = picked
    body = Buffer.from(JSON.stringify(payload), 'utf8')
    headers['content-length'] = String(body.length)
  }
  return { body, headers, cancelled: false }
}

export async function handleDataFolderResponse(s, res, upstream, restart) {
  let text = ''
  try { text = await readLimitedText(upstream, MAX_PROXY_BODY_BYTES) } catch { }
  let shouldRestart = false
  try {
    const result = JSON.parse(text)
    shouldRestart = Boolean(result && !result.restart && result.view && result.view.pending && typeof restart === 'function')
  } catch { }
  for (const [key, value] of upstream.headers) {
    if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
    res.setHeader(key, value)
  }
  res.statusCode = upstream.status
  if (shouldRestart) res.setHeader('x-dsh-magpie-restart', '1')
  res.end(text)
  if (shouldRestart) {
    let triggered = false
    const trigger = () => {
      if (triggered) return
      triggered = true
      // Magpie's web build only records the pending move; restarting applies it (and leaves links behind).
      setTimeout(() => { Promise.resolve(restart()).catch(() => { }) }, 250)
    }
    res.once('finish', trigger)
    res.once('close', trigger)
    if (res.writableFinished) trigger()
  }
  return true
}
