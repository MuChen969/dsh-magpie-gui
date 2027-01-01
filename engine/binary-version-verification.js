import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { assetName, sha256File } from './shared-utilities.js'
import { parseSha256Sums } from './binary-download.js'
import { lookupOfficialSumsForTag } from './official-release-metadata.js'
import { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion } from './binary-version-file.js'

export { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion }

export function readEngineReportedVersion(home) {
  try {
    const text = readFileSync(path.join(home, 'config', 'magpie', 'last-version'), 'utf8').trim()
    return text || null
  } catch {
    return null
  }
}

export function normalizeVersionTag(value) {
  const text = String(value ?? '').trim().replace(/^v/i, '')
  if (!/^\d+(\.\d+)*([-+][0-9A-Za-z.]+)?$/.test(text)) return null
  return `v${text}`
}

export function compareTags(a, b) {
  const parse = (value) => {
    const text = String(value ?? '').trim().replace(/^v/i, '')
    const [core, pre = ''] = text.split(/[-+]/, 2)
    return { core: core.split('.').map((part) => Number.parseInt(part, 10) || 0), pre }
  }
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < Math.max(left.core.length, right.core.length); i++) {
    const diff = (left.core[i] ?? 0) - (right.core[i] ?? 0)
    if (diff !== 0) return diff
  }
  // SemVer: a release is newer than any prerelease of the same core version.
  if (!left.pre && !right.pre) return 0
  if (!left.pre) return 1
  if (!right.pre) return -1
  const lParts = left.pre.split('.')
  const rParts = right.pre.split('.')
  for (let i = 0; i < Math.max(lParts.length, rParts.length); i++) {
    const l = lParts[i] ?? ''
    const r = rParts[i] ?? ''
    if (l === r) continue
    const ln = /^\d+$/.test(l) ? Number(l) : NaN
    const rn = /^\d+$/.test(r) ? Number(r) : NaN
    if (!Number.isNaN(ln) && !Number.isNaN(rn)) return ln - rn
    if (!Number.isNaN(ln)) return -1
    if (!Number.isNaN(rn)) return 1
    return l < r ? -1 : 1
  }
  return 0
}

export async function verifyInstalledBinary(binary, home, logger) {
  const recorded = readBinaryVersionInfo(binary)
  const expected = recorded.sha256
  if (!expected) return { ok: false, reason: 'no recorded SHA-256 sidecar' }
  let actual
  try {
    actual = await sha256File(binary)
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
  if (actual === expected) return { ok: true }

  const reported = readEngineReportedVersion(home)
  const reportedTag = normalizeVersionTag(reported)
  if (reportedTag && recorded.tag && compareTags(reportedTag, recorded.tag) > 0) {
    try {
      const sums = await lookupOfficialSumsForTag(reportedTag)
      const official = parseSha256Sums(sums, path.basename(binary))
      if (!official) {
        return { ok: false, reason: `engine reports ${reportedTag} but the official SHA256SUMS has no entry for ${path.basename(binary)}` }
      }
      if (official === actual) {
        await writeBinaryVersion(binary, reportedTag, actual)
        logger?.info?.(`[magpie-engine] engine self-updated to ${reportedTag}; verified against official SHA256SUMS`)
        return { ok: true, selfUpdated: true, version: reportedTag }
      }
      return { ok: false, reason: `SHA-256 mismatch after engine self-update to ${reportedTag}: got ${actual}, official ${official}` }
    } catch (error) {
      return { ok: false, reason: `SHA-256 mismatch and the reported self-update ${reportedTag} could not be verified against official SHA256SUMS: ${String(error?.message ?? error)}` }
    }
  }
  return { ok: false, reason: `SHA-256 mismatch: got ${actual}, expected ${expected}` }
}

export function managedBinaryInfo(dataDir) {
  const name = assetName()
  const file = path.join(dataDir, 'bin', name)
  const exists = existsSync(file)
  return { name, file, exists, version: exists ? readBinaryVersion(file) : null }
}
