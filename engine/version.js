import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { assetName, sha256File } from './utils.js'
import { lookupOfficialSumsForTag, parseSha256Sums } from './download.js'
import { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion } from './binary-version.js'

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
  return { name, file, exists: existsSync(file), version: existsSync(file) ? readBinaryVersion(file) : null }
}
