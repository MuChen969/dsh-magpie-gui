import { createWriteStream, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'

const LOG_KEEP_FILES = 8

export function openEngineLog(s, pid) {
  const dir = path.join(s.dataDir, 'logs')
  try { mkdirSync(dir, { recursive: true }) } catch { return null }
  try {
    const old = readdirSync(dir)
      .filter((name) => /^engine-.*\.log$/.test(name))
      .map((name) => { try { return { name, mtimeMs: statSync(path.join(dir, name)).mtimeMs } } catch { return null } })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    for (const file of old.slice(LOG_KEEP_FILES - 1)) { try { unlinkSync(path.join(dir, file.name)) } catch { } }
  } catch { }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = path.join(dir, `engine-${stamp}-${pid || 0}.log`)
  let stream = null
  try { stream = createWriteStream(file, { flags: 'a' }) } catch { return null }
  stream.on('error', () => { })
  return {
    file,
    write(text) { try { stream.write(text) } catch { } },
    close() { try { stream.end() } catch { } },
  }
}
