// Minimal stand-in for `magpie web` used by the startup-supervision tests.
// It mimics the signals the real engine exposes:
//   - web port: GET /api/settings (cookie auth), GET /api/update (updater state)
//   - gateway port: GET /v1/models (503 until ready)
//   - config/magpie/gateway.json { addr, pid, version, started }
// Behaviour is selected with FAKE_MODE:
//   ready          -> everything answers immediately
//   replacement    -> same as ready (used after a simulated self-restart)
//   slow-download  -> /api/update reports downloading with growing done/speed
//                     for FAKE_READY_AFTER_MS, gateway only ready after that
//   stall          -> /api/update reports downloading but done never moves;
//                     gateway never becomes ready
//   never          -> no update signal at all; gateway never becomes ready
//   restart        -> writes gateway.json, spawns a replacement after
//                     FAKE_RESTART_AFTER_MS and exits (self-update restart)
//   exit           -> writes gateway.json and exits without a replacement
import http from 'node:http'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const webIdx = args.indexOf('--addr')
const webPort = Number(String(args[webIdx + 1] || '').split(':').pop())
const gwAddr = process.env.MAGPIE_ADDR || '127.0.0.1:0'
const gwPort = Number(gwAddr.split(':').pop())
const webKey = process.env.MAGPIE_WEB_KEY || ''
const configDir = path.join(process.env.XDG_CONFIG_HOME || '', 'magpie')
mkdirSync(configDir, { recursive: true })
const mode = process.env.FAKE_MODE || 'ready'
const version = process.env.FAKE_VERSION || '0.1.8113'
const started = Date.now()
const readyAfter = Number(process.env.FAKE_READY_AFTER_MS || 0)
const restartAfter = Number(process.env.FAKE_RESTART_AFTER_MS || 250)
const TOTAL = 1000
process.on('uncaughtException', (e) => {
  try { appendFileSync(path.join(configDir, 'fake-errors.log'), `UNCAUGHT pid=${process.pid} mode=${mode}: ${e && e.stack || e}\n`) } catch { }
  process.exit(1)
})

function writeGateway() {
  writeFileSync(path.join(configDir, 'gateway.json'), JSON.stringify({
    addr: gwAddr, pid: process.pid, serves: 'web', version, started: new Date().toISOString(),
  }))
}

writeGateway()

if (mode === 'restart') {
  setTimeout(() => {
    // like the real engine's Restart(exe, os.Args[1:], ...): same arguments
    const dbg = path.join(configDir, 'replacement-debug.log')
    const child = spawn(process.execPath, [process.argv[1], ...args], {
      env: { ...process.env, FAKE_MODE: 'replacement' },
      stdio: process.env.FAKE_DEBUG ? ['ignore', 'pipe', 'pipe'] : 'ignore',
      windowsHide: true,
      detached: true,
    })
    if (process.env.FAKE_DEBUG) {
      child.stdout.on('data', (d) => appendFileSync(dbg, 'OUT ' + String(d)))
      child.stderr.on('data', (d) => appendFileSync(dbg, 'ERR ' + String(d)))
      child.on('exit', (c, s) => appendFileSync(dbg, `EXIT ${c} ${s}\n`))
      child.on('error', (e) => appendFileSync(dbg, `ERR spawn ${e.message}\n`))
    }
    child.unref()
    // Exit only after the replacement has written its own pid, the way the
    // new version starts before the old process goes away.
    const deadline = Date.now() + 3000
    const timer = setInterval(() => {
      let gw = null
      try { gw = JSON.parse(readFileSync(path.join(configDir, 'gateway.json'), 'utf8')) } catch { }
      if ((gw && gw.pid !== process.pid) || Date.now() > deadline) {
        clearInterval(timer)
        process.exit(0)
      }
    }, 20)
  }, restartAfter)
} else if (mode === 'exit') {
  setTimeout(() => process.exit(0), 120)
} else {
  const cookieOk = (req) => String(req.headers.cookie || '').includes(`magpie_web_${webPort}=${webKey}`)
  const web = http.createServer((req, res) => {
    if (req.url.startsWith('/api/settings')) {
      if (!cookieOk(req)) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"unauthorized"}') }
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ theme: 'system' }))
    }
    if (req.url.startsWith('/api/update')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      const elapsed = Date.now() - started
      if (mode === 'slow-download') {
        if (elapsed >= readyAfter) {
          return res.end(JSON.stringify({ state: 'ready', current: '0.1.8080', latest: version, done: TOTAL, total: TOTAL }))
        }
        const ratio = Math.min(1, elapsed / Math.max(1, readyAfter))
        return res.end(JSON.stringify({
          state: 'downloading', step: 'download', current: '0.1.8080', latest: version,
          done: Math.max(1, Math.floor(ratio * TOTAL)), total: TOTAL,
          speed: Math.floor(TOTAL / Math.max(1, readyAfter / 1000)),
        }))
      }
      if (mode === 'stall') {
        return res.end(JSON.stringify({ state: 'downloading', step: 'download', latest: version, done: 300, total: TOTAL, speed: 0 }))
      }
      return res.end(JSON.stringify({ state: 'latest', current: version }))
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{}')
  })
  web.listen(webPort, '127.0.0.1')
  const gw = http.createServer((req, res) => {
    if (req.url.startsWith('/v1/models')) {
      const ready = (mode === 'slow-download' || mode === 'replacement')
        ? Date.now() - started >= readyAfter
        : mode === 'ready'
      if (ready) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ data: [{ id: 'fake/model' }] }))
      }
      res.writeHead(503, { 'content-type': 'application/json' })
      return res.end('{"error":"not ready"}')
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{}')
  })
  gw.listen(gwPort, '127.0.0.1')
  process.on('SIGTERM', () => process.exit(0))
}
