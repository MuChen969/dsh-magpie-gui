import { MAX_PROXY_BODY_BYTES, STRIPPED_UPSTREAM_HEADERS } from './engine-constants.js'
import { folderRevealErrorPath, folderRevealRoute } from './host-folder-reveal.js'
import { readLimitedText } from './shared-utilities.js'

export async function handleFolderReveal(s, res, req, pathname, headers, upstream, fetchUpstream) {
  const revealRoute = req.method === 'POST' ? folderRevealRoute(pathname) : null
  if (!revealRoute || upstream.status < 400) return false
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
          return true
        }
      } catch (error) {
        s.logger?.warn?.(`[magpie-engine] folder was opened, but ${viewPath} could not be read back: ${String(error?.message ?? error)}`)
      }
    }
    res.writeHead(204)
    res.end()
    return true
  }
  for (const [key, value] of upstream.headers) {
    if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
    res.setHeader(key, value)
  }
  res.statusCode = upstream.status
  res.end(text)
  return true
}
