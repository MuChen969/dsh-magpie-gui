import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { normalizeMirror } from './../engine/mirror-validation.js'
import { DEFAULT_SETTINGS, SETTINGS_FILE } from './host-constants.js'

export function sanitizeSettings(input) {
  const source = input && typeof input === 'object' ? input : {}
  return {
    mirror: normalizeMirror(source.mirror ?? DEFAULT_SETTINGS.mirror),
  }
}

export function createSettingsStore(settingsFile = SETTINGS_FILE) {
  let settings = { ...DEFAULT_SETTINGS }
  let loaded = false
  let saveQueue = Promise.resolve()

  async function load() {
    try {
      const text = await readFile(settingsFile, 'utf8')
      settings = sanitizeSettings(JSON.parse(text))
    } catch {
      settings = { ...DEFAULT_SETTINGS }
    }
    loaded = true
    return settings
  }

  async function write(next) {
    if (!loaded) {
      throw new Error('settings are still loading; retry in a moment')
    }
    const previous = settings
    settings = sanitizeSettings({ ...settings, ...next })
    const body = JSON.stringify(settings, null, 2)
    const tmp = `${settingsFile}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await mkdir(dirname(settingsFile), { recursive: true })
      await writeFile(tmp, body, 'utf8')
      await rename(tmp, settingsFile)
    } catch (error) {
      settings = previous
      await rm(tmp, { force: true }).catch(() => {})
      throw error
    }
    return settings
  }

  function save(next) {
    const run = saveQueue.then(() => write(next))
    saveQueue = run.catch(() => {})
    return run
  }

  return {
    ready: load(),
    get: () => settings,
    save,
    settle: () => saveQueue,
  }
}
