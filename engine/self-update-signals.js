import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const RECENT_UPDATE_MS = 10 * 60 * 1000

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

export function readGatewayInfo(home) {
  const raw = readJson(path.join(home, 'config', 'magpie', 'gateway.json'))
  if (!raw || typeof raw !== 'object') return null
  const pid = Number(raw.pid)
  return {
    addr: typeof raw.addr === 'string' ? raw.addr : '',
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
    version: typeof raw.version === 'string' ? raw.version : null,
  }
}

function readUpdateArtifacts(home) {
  const local = path.join(home, 'agent-home', 'AppData', 'Local')
  const candidates = process.platform === 'win32'
    ? [path.join(local, 'magpie', 'update')]
    : process.platform === 'darwin'
      ? [
          path.join(home, 'agent-home', 'Library', 'Caches', 'magpie', 'update'),
          path.join(home, 'agent-home', 'Library', 'Application Support', 'magpie', 'update'),
        ]
      : [
          path.join(home, 'agent-home', '.cache', 'magpie', 'update'),
          path.join(home, 'agent-home', '.local', 'share', 'magpie', 'update'),
        ]
  let best = null
  for (const dir of candidates) {
    let ids = []
    try { ids = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) } catch { continue }
    for (const id of ids) {
      let names = []
      try { names = readdirSync(path.join(dir, id)) } catch { continue }
      for (const name of names) {
        if (!name.endsWith('.new')) continue
        try {
          const info = statSync(path.join(dir, id, name))
          if (!best || info.mtimeMs > best.mtimeMs) best = { bytes: info.size, mtimeMs: info.mtimeMs }
        } catch { }
      }
    }
  }
  return best
}

async function readUpdaterState(s, cookie) {
  try {
    const res = await fetch(`${s.webBase}/api/update`, {
      headers: { cookie, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    })
    if (!res.ok) return null
    const body = await res.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0)
    return {
      state: typeof body.state === 'string' ? body.state : '',
      step: typeof body.step === 'string' ? body.step : '',
      done: num(body.done),
      total: num(body.total) || num(body.size),
      version: typeof body.latest === 'string' ? body.latest : '',
    }
  } catch {
    return null
  }
}

export async function sampleUpdateSignals(s, cookie, now = Date.now()) {
  const updater = await readUpdaterState(s, cookie)
  const artifact = readUpdateArtifacts(s.home)
  const gateway = readGatewayInfo(s.home)
  const updating = Boolean(
    (updater && (updater.state === 'downloading' || updater.state === 'ready'))
    || (artifact && now - artifact.mtimeMs < RECENT_UPDATE_MS),
  )
  const key = [
    updater?.state ?? '', updater?.step ?? '', updater?.done ?? '', updater?.total ?? '', updater?.version ?? '',
    artifact?.bytes ?? '', gateway?.pid ?? '', gateway?.version ?? '',
  ].join('|')
  return { updating, key }
}
