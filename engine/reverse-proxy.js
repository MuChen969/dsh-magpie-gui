import {
  FORWARDED_REQUEST_HEADERS, MAX_HTML_BYTES, MAX_PROXY_BODY_BYTES,
  STRIPPED_UPSTREAM_HEADERS, UI_MOUNT, UPSTREAM_HEADERS_TIMEOUT_MS,
} from './engine-constants.js'
import { browserBridge } from './browser-bridge-script.js'
import { proxiedCsp, rewriteUpstreamHtmlPaths } from './html-path-rewriter.js'
import { handleDataFolderResponse, isDataFolderAction, prepareDataFolderMove } from './data-folder-proxy-handler.js'
import { handleFolderReveal } from './folder-reveal-proxy-handler.js'
import { engineError, readLimitedText } from './shared-utilities.js'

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
          const error = engineError(`request body too large (limit ${MAX_PROXY_BODY_BYTES} bytes)`)
          error.statusCode = 413
          throw error
        }
        chunks.push(buf)
      }
      body = chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0)
      headers['content-length'] = String(body.length)
    }

    const pathname = upstreamPath.split('?')[0]
    const dataFolderAction = isDataFolderAction(req, pathname)
    const move = await prepareDataFolderMove(s, req, pathname, headers, body, fetchUpstream, res)
    if (move.cancelled) return
    body = move.body
    const target = `${s.webBase}${upstreamPath}`
    const upstream = await fetchUpstream(target, {
      method: req.method, headers: move.headers, body, redirect: 'manual',
    })

    const location = upstream.headers.get('location')
    if (location) {
      try {
        const u = new URL(location, target)
        if (u.origin === s.webBase) {
          const p = u.pathname === '/' ? `${UI_MOUNT}/` : UI_MOUNT + u.pathname
          res.writeHead(upstream.status, { location: p + u.search + u.hash })
          res.end()
          return
        }
        // Keep external redirects (e.g. OAuth) intact instead of emitting a 3xx without Location.
        res.setHeader('location', location)
      } catch { }
    }

    if (await handleFolderReveal(s, res, req, pathname, move.headers, upstream, fetchUpstream)) return
    if (dataFolderAction && upstream.ok) {
      await handleDataFolderResponse(s, res, upstream, restart)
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
      const cancelOnClose = () => { void reader.cancel().catch(() => { }) }
      res.once('close', cancelOnClose)
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (res.destroyed) { await reader.cancel(); return }
          if (!res.write(value)) {
            await new Promise((resolve) => {
              const settle = () => {
                res.off('drain', settle)
                res.off('close', settle)
                resolve()
              }
              res.once('drain', settle)
              res.once('close', settle)
            })
          }
        }
        res.end()
      } catch (error) {
        res.destroy(error)
      } finally {
        res.off('close', cancelOnClose)
      }
    } else { res.end() }
  }
}
