import {
  FORWARDED_REQUEST_HEADERS, MAX_HTML_BYTES, MAX_PROXY_BODY_BYTES,
  STRIPPED_UPSTREAM_HEADERS, UI_MOUNT, UPSTREAM_HEADERS_TIMEOUT_MS,
} from './constants.js'
import { browserBridge, proxiedCsp, rewriteUpstreamHtmlPaths } from './html.js'
import { folderRevealErrorPath, folderRevealRoute } from './processes.js'
import { engineError, readLimitedText } from './utils.js'

export function createProxy(s, { restart } = {}) {
  async function fetchUpstream(url, init) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), UPSTREAM_HEADERS_TIMEOUT_MS)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  async function readCurrentDataFolderView() {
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

  return async function proxy(req, res, upstreamPath) {
    if (s.engineState !== 'ready') throw engineError('engine is not ready')
    const headers = {}
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase()
      if (FORWARDED_REQUEST_HEADERS.has(lower)) headers[lower] = value
    }
    headers.origin = s.webBase
    headers.referer = `${s.webBase}/`
    headers.cookie = `magpie_web_${s.webPort}=${s.webKey}`
    headers['accept-encoding'] = 'identity'

    let body
    if (!['GET', 'HEAD'].includes(req.method)) {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buf.length
        if (size > MAX_PROXY_BODY_BYTES) {
          throw engineError(`request body too large (limit ${MAX_PROXY_BODY_BYTES} bytes)`)
        }
        chunks.push(buf)
      }
      body = chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0)
      headers['content-length'] = String(body.length)
    }

    const pathname = upstreamPath.split('?')[0]
    const dataFolderAction = req.method === 'POST'
      && (pathname === '/api/datafolder/move' || pathname === '/api/datafolder/home')
    if (pathname === '/api/datafolder/move' && req.method === 'POST' && body && body.length > 0) {
      let payload = null
      try { payload = JSON.parse(body.toString('utf8')) } catch { }
      const missingDir = payload && typeof payload === 'object' && !Array.isArray(payload)
        && (typeof payload.dir !== 'string' || !payload.dir.trim())
      if (missingDir) {
        const picked = typeof s.pickHostFolder === 'function' ? await s.pickHostFolder() : null
        if (picked === '') {
          // Cancelling the native picker should simply dismiss Magpie's confirmation, not show an error.
          let view = null
          try { view = await readCurrentDataFolderView() } catch { }
          if (view) {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            res.end(JSON.stringify({ restart: false, view }))
            return
          }
        } else if (typeof picked === 'string' && picked) {
          payload.dir = picked
          body = Buffer.from(JSON.stringify(payload), 'utf8')
          headers['content-length'] = String(body.length)
        }
      }
    }

    const target = `${s.webBase}${upstreamPath}`
    const upstream = await fetchUpstream(target, {
      method: req.method, headers, body, redirect: 'manual',
    })

    const location = upstream.headers.get('location')
    if (location) {
      try {
        const u = new URL(location, target)
        if (u.origin === s.webBase) {
          const p = u.pathname === '/' ? `${UI_MOUNT}/` : UI_MOUNT + u.pathname
          res.writeHead(302, { location: p + u.search + u.hash })
          res.end()
          return
        }
      } catch { }
    }

    const revealRoute = req.method === 'POST' ? folderRevealRoute(pathname) : null
    if (revealRoute && upstream.status >= 400) {
      let text = ''
      try { text = await readLimitedText(upstream, MAX_PROXY_BODY_BYTES) } catch { }
      const folder = folderRevealErrorPath(text)
      if (folder && await s.openHostFolder(folder)) {
        s.logger?.info?.(`[magpie-engine] opened folder on host for ${pathname}: ${folder}`)
        const { viewPath, wrapView } = revealRoute
        if (viewPath) {
          try {
            const viewHeaders = { ...headers }
            delete viewHeaders['content-length']
            delete viewHeaders['content-type']
            const viewResponse = await fetchUpstream(`${s.webBase}${viewPath}`, { method: 'GET', headers: viewHeaders, redirect: 'manual' })
            if (viewResponse.ok) {
              const viewText = await readLimitedText(viewResponse, MAX_PROXY_BODY_BYTES)
              const payload = wrapView
                ? JSON.stringify({ view: JSON.parse(viewText) })
                : viewText
              res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
              res.end(payload)
              return
            }
          } catch (error) {
            s.logger?.warn?.(`[magpie-engine] folder was opened, but ${viewPath} could not be read back: ${String(error?.message ?? error)}`)
          }
        }
        res.writeHead(204)
        res.end()
        return
      }
      for (const [key, value] of upstream.headers) {
        if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
        res.setHeader(key, value)
      }
      res.statusCode = upstream.status
      res.end(text)
      return
    }

    if (dataFolderAction && upstream.ok) {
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
      return
    }

    for (const [key, value] of upstream.headers) {
      if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
      res.setHeader(key, value)
    }

    const contentType = upstream.headers.get('content-type') || ''
    const isHtml = /\btext\/html\b/i.test(contentType) && !['HEAD'].includes(req.method)
    if (isHtml) {
      let html = await readLimitedText(upstream, MAX_HTML_BYTES)
      html = rewriteUpstreamHtmlPaths(html, UI_MOUNT)
      const injection = `<base href="${UI_MOUNT}/"><script>${browserBridge(UI_MOUNT)}</script>`
      html = /<head\b[^>]*>/i.test(html)
        ? html.replace(/<head\b[^>]*>/i, (m) => m + injection)
        : injection + html
      res.setHeader('content-security-policy', proxiedCsp())
      res.statusCode = upstream.status
      res.end(html)
      return
    }

    res.statusCode = upstream.status
    if (upstream.body) {
      const reader = upstream.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          res.write(value)
        }
      } finally { res.end() }
    } else { res.end() }
  }
}
