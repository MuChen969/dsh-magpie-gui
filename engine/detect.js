import { existsSync, readFileSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SELF_PACKAGE_NAME } from './constants.js'
import { managedBinaryInfo } from './version.js'

const DUPLICATE_CACHE_TTL_MS = 30_000
const DUPLICATE_CACHE_MAX = 8
const duplicateCache = new Map()

export async function detectExistingMagpieCached(options = {}) {
  const key = `${options.dataDir ?? ''}`
  const hit = duplicateCache.get(key)
  if (hit && Date.now() - hit.at < DUPLICATE_CACHE_TTL_MS) return hit.value
  const value = await detectExistingMagpie(options)
  const now = Date.now()
  for (const [k, entry] of duplicateCache) {
    if (now - entry.at >= DUPLICATE_CACHE_TTL_MS) duplicateCache.delete(k)
  }
  if (duplicateCache.size >= DUPLICATE_CACHE_MAX && !duplicateCache.has(key)) {
    const oldest = duplicateCache.keys().next()
    if (!oldest.done) duplicateCache.delete(oldest.value)
  }
  duplicateCache.set(key, { at: now, value })
  return value
}

export function invalidateDuplicateCache() {
  duplicateCache.clear()
}

export async function detectExistingMagpie({ dataDir } = {}) {
  const found = []
  const notes = []
  const seenLocations = new Set()
  const addFound = (item) => {
    const key = item.path ? path.resolve(item.path).toLowerCase() : `${item.kind}:${item.name}`
    if (seenLocations.has(key)) return
    seenLocations.add(key)
    found.push(item)
  }

  try {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const profileDir = process.env.DSH_PROFILE_DIR
    const candidates = []
    if (profileDir) candidates.push(path.join(profileDir, 'node_modules'))
    candidates.push(path.join(dshHome, 'plugins', 'node_modules'))
    for (const nodeModules of candidates) {
      if (!existsSync(nodeModules)) continue
      for (const entry of readdirSync(nodeModules)) {
        if (entry.startsWith('.')) continue
        let names
        if (entry.startsWith('@')) {
          try {
            names = readdirSync(path.join(nodeModules, entry)).map((sub) => `${entry}/${sub}`)
          } catch {
            continue
          }
        } else {
          names = [entry]
        }
        for (const name of names) {
          const lower = name.toLowerCase()
          if (!lower.includes('magpie')) continue
          if (name === SELF_PACKAGE_NAME || lower === SELF_PACKAGE_NAME.toLowerCase()) continue
          const pkgFile = path.join(nodeModules, name, 'package.json')
          let description = ''
          try {
            const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
            description = String(pkg.description || '')
          } catch { }
          addFound({
            kind: 'dsh-plugin',
            name,
            detail: description,
            path: path.join(nodeModules, name),
          })
        }
      }
    }
  } catch (error) {
    notes.push(`plugin scan: ${String(error?.message ?? error)}`)
  }

  let managed = null
  if (dataDir) {
    const info = managedBinaryInfo(dataDir)
    managed = { name: info.name, exists: info.exists, path: info.file }
  }

  return { duplicates: found, managed, notes, hasDuplicate: found.length > 0 }
}
