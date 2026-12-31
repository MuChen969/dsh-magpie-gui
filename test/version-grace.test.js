import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { verifyInstalledBinaryOnce, verifyInstalledBinaryWithGrace } from '../engine/version.js'
import { readBinaryVersionInfo } from '../engine/binary-version.js'

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const quietLogger = { info: () => { }, warn: () => { } }

function setup({ binaryContent = Buffer.from('new-binary'), sidecarTag = 'v0.1.8080', sidecarSha, lastVersion = '0.1.8080', gatewayVersion, oldMtime = false } = {}) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'magpie-verify-'))
  const cfg = path.join(home, 'config', 'magpie')
  mkdirSync(cfg, { recursive: true })
  const binDir = path.join(home, 'bin')
  mkdirSync(binDir, { recursive: true })
  const binary = path.join(binDir, 'magpie-windows-amd64.exe')
  writeFileSync(binary, binaryContent)
  const oldSha = sidecarSha || sha(Buffer.from('old-binary'))
  writeFileSync(`${binary}.version.json`, JSON.stringify({ tag: sidecarTag, sha256: oldSha }))
  if (lastVersion) writeFileSync(path.join(cfg, 'last-version'), lastVersion)
  if (gatewayVersion) writeFileSync(path.join(cfg, 'gateway.json'), JSON.stringify({ version: gatewayVersion, pid: 1, addr: '127.0.0.1:1' }))
  if (oldMtime) {
    const t = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(binary, t, t)
  }
  return {
    home, cfg, binary, newSha: sha(binaryContent),
    cleanup: () => rmSync(home, { recursive: true, force: true }),
  }
}

const sumsFor = (binary, hash) => `${hash}  ${path.basename(binary)}\n`

test('self-update settling: hash mismatch is pending until the new version reports itself, then verified against the official sums', async () => {
  const ctx = setup({ lastVersion: '0.1.8080' })
  try {
    let pendingSeen = 0
    const result = await verifyInstalledBinaryWithGrace(ctx.binary, ctx.home, quietLogger, {
      graceMs: 1000, pollMs: 10,
      lookupOfficialSumsForTag: async (tag) => { assert.equal(tag, 'v0.1.8113'); return sumsFor(ctx.binary, ctx.newSha) },
      onPending: () => {
        pendingSeen += 1
        // the new engine writes last-version when it starts
        writeFileSync(path.join(ctx.cfg, 'last-version'), '0.1.8113')
      },
    })
    assert.equal(result.ok, true)
    assert.equal(result.selfUpdated, true)
    assert.equal(result.version, 'v0.1.8113')
    assert.ok(pendingSeen >= 1)
    const sidecar = readBinaryVersionInfo(ctx.binary)
    assert.equal(sidecar.tag, 'v0.1.8113')
    assert.equal(sidecar.sha256, ctx.newSha)
  } finally { ctx.cleanup() }
})

test('gateway.json version is used as a hint before last-version catches up', async () => {
  const ctx = setup({ lastVersion: '0.1.8080', gatewayVersion: '0.1.8113' })
  try {
    const result = await verifyInstalledBinaryOnce(ctx.binary, ctx.home, quietLogger, {
      lookupOfficialSumsForTag: async () => sumsFor(ctx.binary, ctx.newSha),
    })
    assert.equal(result.ok, true)
    assert.equal(result.selfUpdated, true)
    assert.equal(readBinaryVersionInfo(ctx.binary).tag, 'v0.1.8113')
  } finally { ctx.cleanup() }
})

test('never reported: pending until the grace window ends, then fails without rewriting the sidecar', async () => {
  const ctx = setup({ lastVersion: '0.1.8080' })
  try {
    let pendingSeen = 0
    const result = await verifyInstalledBinaryWithGrace(ctx.binary, ctx.home, quietLogger, {
      graceMs: 150, pollMs: 20,
      lookupOfficialSumsForTag: async () => { throw new Error('should not be called') },
      onPending: () => { pendingSeen += 1 },
    })
    assert.equal(result.ok, false)
    assert.equal(result.timedOut, true)
    assert.ok(pendingSeen >= 1)
    assert.equal(readBinaryVersionInfo(ctx.binary).tag, 'v0.1.8080', 'sidecar must not be rewritten')
  } finally { ctx.cleanup() }
})

test('an old binary with a real mismatch fails at once (not treated as a settling self-update)', async () => {
  const ctx = setup({ lastVersion: '0.1.8080', oldMtime: true })
  try {
    const result = await verifyInstalledBinaryOnce(ctx.binary, ctx.home, quietLogger, {})
    assert.equal(result.ok, false)
    assert.equal(result.pending, false)
    assert.match(result.reason, /SHA-256 mismatch/)
  } finally { ctx.cleanup() }
})

test('reported version newer but the official sums do not match: terminal failure', async () => {
  const ctx = setup({ lastVersion: '0.1.8080' })
  try {
    let calls = 0
    const result = await verifyInstalledBinaryWithGrace(ctx.binary, ctx.home, quietLogger, {
      graceMs: 1000, pollMs: 10,
      lookupOfficialSumsForTag: async () => sumsFor(ctx.binary, '0'.repeat(64)),
      onPending: () => {
        calls += 1
        writeFileSync(path.join(ctx.cfg, 'last-version'), '0.1.8113')
      },
    })
    assert.equal(result.ok, false)
    assert.equal(result.timedOut, undefined)
    assert.match(result.reason, /official/)
    assert.equal(calls, 1, 'a definitive official mismatch must not be retried within the grace window')
    assert.equal(readBinaryVersionInfo(ctx.binary).tag, 'v0.1.8080')
  } finally { ctx.cleanup() }
})

test('official sums unreachable: pending, then times out within the grace window', async () => {
  const ctx = setup({ lastVersion: '0.1.8113' })
  try {
    const result = await verifyInstalledBinaryWithGrace(ctx.binary, ctx.home, quietLogger, {
      graceMs: 100, pollMs: 20,
      lookupOfficialSumsForTag: async () => { throw new Error('network down') },
    })
    assert.equal(result.ok, false)
    assert.equal(result.timedOut, true)
    assert.match(result.reason, /could not verify the reported self-update/)
  } finally { ctx.cleanup() }
})
