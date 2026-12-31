import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { assetName, sha256File, sleep } from './utils.js'
import { lookupOfficialSumsForTag, parseSha256Sums } from './download.js'
import { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion } from './binary-version.js'
import { readEngineReportedVersion, readGatewayInfo } from './self-update.js'

export { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion, readEngineReportedVersion }

export function normalizeVersionTag(value) {
  const text = String(value ?? '').trim().replace(/^v/i, '')
  if (!/^\d+(\.\d+)*([-+][0-9A-Za-z.]+)?$/.test(text)) return null
  return `v${text}`
}

export function compareTags(a, b) {
  const segments = (value) => String(value ?? '').trim().replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => {
      const n = Number.parseInt(part, 10)
      return Number.isFinite(n) ? n : 0
    })
  const left = segments(a)
  const right = segments(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const l = left[i] ?? 0
    const r = right[i] ?? 0
    if (l !== r) return l - r
  }
  return 0
}

const DEFAULT_RECENT_BINARY_MS = 10 * 60 * 1000
const DEFAULT_GRACE_MS = 60 * 1000
const DEFAULT_GRACE_POLL_MS = 1500

// One verification pass. The result carries `pending: true` when the binary
// looks like it is in the middle of an engine self-update (swapped but not
// reported yet, or the official checksum could not be fetched right now) -
// the caller should retry within a grace window instead of failing at once.
export async function verifyInstalledBinaryOnce(binary, home, logger, options = {}) {
  const recorded = readBinaryVersionInfo(binary)
  const expected = recorded.sha256
  if (!expected) return { ok: false, pending: false, reason: 'no recorded SHA-256 sidecar' }
  let actual
  try {
    actual = await sha256File(binary)
  } catch (error) {
    // The binary can be mid-swap during a self-update (EBUSY / EPERM / ENOENT).
    return { ok: false, pending: true, reason: `could not read the installed binary yet: ${String(error?.message ?? error)}` }
  }
  if (actual === expected) return { ok: true }

  // The engine swapped the binary. The version it reports may lag a few
  // seconds behind: `last-version` is written as the new version starts and
  // `gateway.json` is written by it too. Any newer tag is a candidate to
  // check against the official SHA256SUMS.
  const reportedTag = normalizeVersionTag(readEngineReportedVersion(home))
  const gatewayTag = normalizeVersionTag(readGatewayInfo(home)?.version)
  let candidate = null
  for (const tag of [reportedTag, gatewayTag]) {
    if (!tag || !recorded.tag) continue
    if (compareTags(tag, recorded.tag) > 0 && (!candidate || compareTags(tag, candidate) > 0)) candidate = tag
  }
  if (candidate) {
    const lookup = options.lookupOfficialSumsForTag || lookupOfficialSumsForTag
    try {
      const sums = await lookup(candidate)
      const official = parseSha256Sums(sums, path.basename(binary))
      if (!official) {
        return { ok: false, pending: false, reason: `engine reports ${candidate} but the official SHA256SUMS has no entry for ${path.basename(binary)}` }
      }
      if (official === actual) {
        await writeBinaryVersion(binary, candidate, actual)
        logger?.info?.(`[magpie-engine] engine self-updated to ${candidate}; verified against official SHA256SUMS`)
        return { ok: true, selfUpdated: true, version: candidate }
      }
      return { ok: false, pending: false, reason: `SHA-256 mismatch after engine self-update to ${candidate}: got ${actual}, official ${official}` }
    } catch (error) {
      return { ok: false, pending: true, reason: `SHA-256 mismatch; could not verify the reported self-update ${candidate} against official SHA256SUMS yet: ${String(error?.message ?? error)}` }
    }
  }

  // No newer version reported yet. If the binary was written recently the
  // self-update is probably still settling, so wait within the grace window
  // for `last-version` / `gateway.json` to name the new version.
  let mtimeMs = 0
  try { mtimeMs = statSync(binary).mtimeMs } catch { }
  const recentMs = options.recentBinaryMs ?? DEFAULT_RECENT_BINARY_MS
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  if (mtimeMs > 0 && now - mtimeMs < recentMs) {
    return { ok: false, pending: true, reason: 'SHA-256 mismatch; the binary was just replaced (engine self-update settling)' }
  }
  return { ok: false, pending: false, reason: `SHA-256 mismatch: got ${actual}, expected ${expected}` }
}

// Poll verification for up to `graceMs` while it is `pending`. The sidecar
// is still only rewritten after the actual hash matched the official
// SHA256SUMS for the newly reported version - this never runs an unverified
// binary.
export async function verifyInstalledBinaryWithGrace(binary, home, logger, options = {}) {
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS
  const pollMs = options.pollMs ?? DEFAULT_GRACE_POLL_MS
  const shouldStop = options.shouldStop || (() => false)
  const onPending = options.onPending || (() => { })
  const wait = options.sleep || sleep
  const now = typeof options.now === 'function' ? options.now : Date.now
  const startedAt = now()
  let last = null
  for (;;) {
    if (shouldStop()) return { ok: false, stopped: true, reason: 'stopped while verifying the installed binary' }
    last = await verifyInstalledBinaryOnce(binary, home, logger, options)
    if (last.ok) return last
    if (!last.pending) return last
    onPending(last)
    const elapsed = now() - startedAt
    if (elapsed >= graceMs) {
      return { ...last, pending: false, timedOut: true, reason: `${last.reason} (still not verified after ${Math.round(elapsed / 1000)}s)` }
    }
    await wait(Math.min(pollMs, Math.max(50, graceMs - elapsed)))
  }
}

// Kept for callers that only need a single pass.
export async function verifyInstalledBinary(binary, home, logger) {
  return verifyInstalledBinaryOnce(binary, home, logger)
}

export function managedBinaryInfo(dataDir) {
  const name = assetName()
  const file = path.join(dataDir, 'bin', name)
  return { name, file, exists: existsSync(file), version: existsSync(file) ? readBinaryVersion(file) : null }
}
