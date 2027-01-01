import { readFileSync } from 'node:fs'
import { promises as fsp } from 'node:fs'

export function versionFileFor(binary) {
  return `${binary}.version.json`
}

export async function writeBinaryVersion(binary, tag, sha256) {
  try {
    await fsp.writeFile(versionFileFor(binary), JSON.stringify({ tag, sha256 }), 'utf8')
  } catch {
  }
}

export function readBinaryVersionInfo(binary) {
  try {
    const parsed = JSON.parse(readFileSync(versionFileFor(binary), 'utf8'))
    return {
      tag: typeof parsed?.tag === 'string' ? parsed.tag : null,
      sha256: typeof parsed?.sha256 === 'string' ? parsed.sha256 : null,
    }
  } catch {
    return { tag: null, sha256: null }
  }
}

export function readBinaryVersion(binary) {
  return readBinaryVersionInfo(binary).tag
}
