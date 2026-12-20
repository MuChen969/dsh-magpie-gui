import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ORIGIN = 'http://127.0.0.1:59421'

async function loadHost(home) {
  process.env.DSH_HOME = home
  const mod = await import(`../index.js?host-test=${Date.now()}-${Math.random()}`)
  return mod
}

function makeCtx({ bundles = () => [], remoteAddress = '127.0.0.1' } = {}) {
  const routes = []
  const listeners = new Map()
  const ctx = {
    logger: { info() {}, warn() {} },
    webServer: {
      register(route) { routes.push(route); return () => {} },
      getOrigin() { return ORIGIN },
    },
    pluginManager: { async listBundles() { return bundles() } },
    on(event, cb) {
      const set = listeners.get(event) || new Set()
      set.add(cb)
      listeners.set(event, set)
      return () => set.delete(cb)
    },
  }
  return { ctx, routes, listeners, remoteAddress }
}

function findRoute(routes, path) {
  const route = routes.find((r) => r.path === path)
  assert.ok(route, `route ${path} registered`)
  return route
}

async function call(route, { method = 'GET', headers = {}, body = undefined, remoteAddress = '127.0.0.1' } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const req = {
    method,
    headers: { host: '127.0.0.1:59421', ...headers },
    socket: { remoteAddress },
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
  }
  const out = { status: 0, headers: {}, body: '', headersSent: false }
  const res = {
    writeHead(code, hdrs) { out.status = code; Object.assign(out.headers, hdrs || {}); out.headersSent = true },
    setHeader(k, v) { out.headers[k.toLowerCase()] = v },
    write(chunk) { out.body += chunk?.toString?.() ?? String(chunk) },
    end(chunk) { if (chunk) out.body += chunk.toString(); out.headersSent = true },
  }
  await route.handler(req, res)
  let json = null
  try { json = JSON.parse(out.body) } catch { }
  return { ...out, json }
}

const sameOrigin = { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }

test('host inject list and routes', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    const { inject, apply } = await loadHost(home)
    assert.deepEqual(inject, ['webServer', 'pluginManager'])
    const { ctx, routes } = makeCtx()
    const dispose = apply(ctx)
    assert.ok(routes.some((r) => r.kind === 'prefix' && r.path === '/api/dsh-magpie/ui'))
    for (const path of ['/api/dsh-magpie/install/status', '/api/dsh-magpie/install/config', '/api/dsh-magpie/install',
      '/api/dsh-magpie/uninstall-engine', '/api/dsh-magpie/status', '/api/dsh-magpie/gui',
      '/api/dsh-magpie/start', '/api/dsh-magpie/stop', '/api/dsh-magpie/reset']) {
      assert.ok(routes.some((r) => r.path === path), path)
    }
    await dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('admit: loopback peer + loopback host + same-origin proof for writes', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    const { apply } = await loadHost(home)
    const { ctx, routes } = makeCtx()
    const dispose = apply(ctx)
    const config = findRoute(routes, '/api/dsh-magpie/install/config')
    assert.equal((await call(config)).status, 200)
    assert.equal((await call(config, { method: 'POST', body: { mirror: '' } })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, body: {} })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: { 'sec-fetch-site': 'same-site' }, body: {} })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: { ...sameOrigin, host: 'evil.example' }, body: {} })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: sameOrigin, body: {}, remoteAddress: '10.0.0.5' })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: sameOrigin, body: {}, remoteAddress: '::ffff:10.0.0.5' })).status, 403)
    assert.equal((await call(config, { method: 'POST', headers: sameOrigin, body: { mirror: '' }, remoteAddress: '::ffff:127.0.0.1' })).status, 200)
    await dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('mirror config: invalid input is rejected with 400 and leaves the saved value untouched', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    const { apply } = await loadHost(home)
    const { ctx, routes } = makeCtx()
    const dispose = apply(ctx)
    const config = findRoute(routes, '/api/dsh-magpie/install/config')
    const good = await call(config, { method: 'POST', headers: sameOrigin, body: { mirror: 'https://mirror.example.com' } })
    assert.equal(good.status, 200)
    assert.equal(good.json.settings.mirror, 'https://mirror.example.com/')
    for (const bad of ['http://mirror.example.com/', 'https://127.0.0.1/', 'https://localhost/', 'https://user:pw@example.com/', 'not a url']) {
      const res = await call(config, { method: 'POST', headers: sameOrigin, body: { mirror: bad } })
      assert.equal(res.status, 400, bad)
      assert.equal(res.json.code, 'invalidMirror', bad)
    }
    const after = await call(config)
    assert.equal(after.json.settings.mirror, 'https://mirror.example.com/', 'invalid input must not overwrite the saved mirror')
    const cleared = await call(config, { method: 'POST', headers: sameOrigin, body: { mirror: '' } })
    assert.equal(cleared.json.settings.mirror, '')
    assert.equal((await call(config, { method: 'DELETE', headers: sameOrigin })).status, 405)
    await dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('start/gui report failure instead of ok when the engine is not ready', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    const { apply } = await loadHost(home)
    const { ctx, routes } = makeCtx()
    const dispose = apply(ctx)
    const start = findRoute(routes, '/api/dsh-magpie/start')
    const res = await call(start, { method: 'POST', headers: sameOrigin, body: {} })
    assert.equal(res.status, 503)
    assert.equal(res.json.ok, false)
    assert.equal(res.json.code, 'startFailed')
    const gui = findRoute(routes, '/api/dsh-magpie/gui')
    const guiRes = await call(gui)
    assert.equal(guiRes.status, 503)
    assert.equal(guiRes.json.ok, false)
    assert.equal(guiRes.json.code, 'startFailed')
    await dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('manual engine uninstall removes data but keeps the mirror setting', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    const { apply } = await loadHost(home)
    const { ctx, routes } = makeCtx()
    const dispose = apply(ctx)
    const config = findRoute(routes, '/api/dsh-magpie/install/config')
    await call(config, { method: 'POST', headers: sameOrigin, body: { mirror: 'https://mirror.example.com' } })
    const dataDir = join(home, 'Magpie-Engine')
    await mkdir(join(dataDir, 'bin'), { recursive: true })
    await writeFile(join(dataDir, 'bin', 'x'), 'data')
    const res = await call(findRoute(routes, '/api/dsh-magpie/uninstall-engine'), { method: 'POST', headers: sameOrigin, body: {} })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    await assert.rejects(access(dataDir))
    const status = await call(findRoute(routes, '/api/dsh-magpie/install/status'))
    assert.equal(status.json.installed, false)
    assert.equal(status.json.settings.mirror, 'https://mirror.example.com/')
    await dispose()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('plugin removal through the root event host purges engine data and settings', async () => {
  const home = await mkdtemp(join(tmpdir(), 'magpie-host-'))
  try {
    let installed = true
    const { apply } = await loadHost(home)
    const { ctx, routes, listeners } = makeCtx({ bundles: () => (installed ? [{ name: 'dsh-magpie-gui', installed: true, enabled: true }] : []) })
    const dispose = apply(ctx)
    await call(findRoute(routes, '/api/dsh-magpie/install/config'), { method: 'POST', headers: sameOrigin, body: { mirror: 'https://mirror.example.com' } })
    const dataDir = join(home, 'Magpie-Engine')
    await mkdir(join(dataDir, 'bin'), { recursive: true })
    await writeFile(join(dataDir, 'bin', 'x'), 'data')
    const op = listeners.get('plugin-manager/operation')
    assert.equal(op.size, 1)
    const emit = (payload) => { for (const cb of [...op]) cb(payload) }
    emit({ id: 'r1', reason: 'remove', stage: 'remove', target: 'dsh-magpie-gui', phase: 'started' })
    await dispose()
    installed = false
    emit({ id: 'r1', reason: 'remove', stage: 'remove', target: 'dsh-magpie-gui', phase: 'settled', application: 'applied' })
    await new Promise((r) => setTimeout(r, 300))
    await access(dataDir)
    await new Promise((r) => setTimeout(r, 3000))
    await assert.rejects(access(dataDir))
    await assert.rejects(access(join(home, 'dsh-magpie-settings.json')))
    assert.equal(op.size, 0, 'root listener released after purge')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
