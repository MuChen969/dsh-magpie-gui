import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  readUpdateArtifacts, readGatewayInfo, readFetchedAt, readUrgentVersion,
  isUpdatingSignal, normalizeUpdater, buildProgress, progressKey,
} from '../engine/self-update.js'

function tmp() {
  return mkdtempSync(path.join(os.tmpdir(), 'magpie-signals-'))
}

test('readUpdateArtifacts finds the newest .new file under the Windows update dir', () => {
  const home = tmp()
  try {
    const dir = path.join(home, 'agent-home', 'AppData', 'Local', 'magpie', 'update', 'd4fa88bb1b14')
    mkdirSync(dir, { recursive: true })
    const f = path.join(dir, 'magpie-windows-amd64.exe.new')
    writeFileSync(f, Buffer.alloc(1234))
    const art = readUpdateArtifacts(home, 'win32')
    assert.ok(art)
    assert.equal(art.bytes, 1234)
    assert.equal(art.file, f)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('readUpdateArtifacts returns null when there is no update dir', () => {
  const home = tmp()
  try {
    assert.equal(readUpdateArtifacts(home, 'win32'), null)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('gateway.json / update-fetched.json / update-behind.json are parsed defensively', () => {
  const home = tmp()
  try {
    const cfg = path.join(home, 'config', 'magpie')
    mkdirSync(cfg, { recursive: true })
    writeFileSync(path.join(cfg, 'gateway.json'), JSON.stringify({ addr: '127.0.0.1:59214', pid: 4321, serves: 'web', version: '0.1.8113', started: '2026-12-31T10:38:43Z' }))
    writeFileSync(path.join(cfg, 'update-fetched.json'), JSON.stringify({ at: '2026-12-31T18:30:24.1666096+08:00' }))
    writeFileSync(path.join(cfg, 'update-behind.json'), JSON.stringify({ base: '0.1.8080', hushed: '0001-01-01T00:00:00Z', urgent: '0.1.8113' }))
    const gw = readGatewayInfo(home)
    assert.equal(gw.pid, 4321)
    assert.equal(gw.version, '0.1.8113')
    assert.equal(gw.addr, '127.0.0.1:59214')
    assert.equal(readFetchedAt(home), Date.parse('2026-12-31T18:30:24.1666096+08:00'))
    assert.equal(readUrgentVersion(home), '0.1.8113')
    writeFileSync(path.join(cfg, 'gateway.json'), 'not json')
    assert.equal(readGatewayInfo(home), null)
    assert.equal(readUrgentVersion(home), '0.1.8113')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('isUpdatingSignal: downloading / staged / recent urgent fetch / recent artifact, but not stale ones', () => {
  const now = 10_000_000
  assert.equal(isUpdatingSignal({ updater: { state: 'downloading' }, now }), true)
  assert.equal(isUpdatingSignal({ updater: { state: 'ready' }, now }), true)
  assert.equal(isUpdatingSignal({ updater: { state: 'found' }, now }), false)
  assert.equal(isUpdatingSignal({ updater: { state: 'latest' }, now }), false)
  assert.equal(isUpdatingSignal({ artifact: { mtimeMs: now - 1000 }, now }), true)
  assert.equal(isUpdatingSignal({ artifact: { mtimeMs: now - 60 * 60_000 }, now }), false)
  assert.equal(isUpdatingSignal({ urgent: '0.1.8113', fetchedAtMs: now - 1000, now }), true)
  assert.equal(isUpdatingSignal({ urgent: '0.1.8113', fetchedAtMs: now - 60 * 60_000, now }), false)
  assert.equal(isUpdatingSignal({ urgent: '0.1.8113', fetchedAtMs: null, now }), false)
})

test('buildProgress prefers the engine counters and falls back to the .new file size', () => {
  const p1 = buildProgress({ updater: { state: 'downloading', step: 'download', latest: '0.1.8113', done: 500, total: 1000, speed: 100 } })
  assert.equal(p1.percent, 50)
  assert.equal(p1.speedBps, 100)
  assert.equal(p1.etaSec, 5)
  assert.equal(p1.version, '0.1.8113')
  const p2 = buildProgress({ updater: null, artifact: { bytes: 2000 }, urgent: '0.1.8113' })
  assert.equal(p2.done, 2000)
  assert.equal(p2.total, 0)
  assert.equal(p2.percent, null)
  assert.equal(p2.version, '0.1.8113')
  const p3 = buildProgress({ updater: { state: 'ready', done: 1000, total: 1000 } })
  assert.equal(p3.percent, 100)
  assert.equal(p3.etaSec, null)
})

test('normalizeUpdater accepts size as total for the found state', () => {
  const u = normalizeUpdater({ state: 'found', latest: '0.1.8113', size: 139852288 })
  assert.equal(u.total, 139852288)
  assert.equal(u.done, 0)
})

test('progressKey changes when done, state or the gateway pid/version changes', () => {
  const a = progressKey({ state: 'downloading', step: 'download', done: 100, total: 1000 }, { gateway: { pid: 1, version: '0.1.8080' } })
  const b = progressKey({ state: 'downloading', step: 'download', done: 200, total: 1000 }, { gateway: { pid: 1, version: '0.1.8080' } })
  const c = progressKey({ state: 'downloading', step: 'download', done: 200, total: 1000 }, { gateway: { pid: 2, version: '0.1.8080' } })
  assert.notEqual(a, b)
  assert.notEqual(b, c)
})
