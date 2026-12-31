// Read-only signals that tell whether the embedded Magpie engine is busy
// updating itself. The engine checks for updates ~5s after `magpie web`
// starts; an urgent release is downloaded at once (a full ~140MB package),
// and a later restart swaps the binary and relaunches into the new version.
// During that time the gateway / web API may not answer yet, so the plugin
// must not treat a slow start as a failure.
//
// Everything here is defensive: engine internals may change between
// versions, so a missing or malformed file simply yields "no signal".

import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const RECENT_UPDATE_MS = 10 * 60 * 1000
const RECENT_FETCH_MS = 10 * 60 * 1000

export function readJsonSafe(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

// <home>/config/magpie/gateway.json: { addr, pid, serves, version, started, host }
export function readGatewayInfo(home) {
  const raw = readJsonSafe(path.join(home, 'config', 'magpie', 'gateway.json'))
  if (!raw || typeof raw !== 'object') return null
  const pid = Number(raw.pid)
  return {
    addr: typeof raw.addr === 'string' ? raw.addr : '',
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
    serves: typeof raw.serves === 'string' ? raw.serves : '',
    version: typeof raw.version === 'string' ? raw.version : null,
    started: typeof raw.started === 'string' ? raw.started : null,
  }
}

// <home>/config/magpie/last-version: the version the engine last ran as.
export function readEngineReportedVersion(home) {
  try {
    const text = readFileSync(path.join(home, 'config', 'magpie', 'last-version'), 'utf8').trim()
    return text || null
  } catch {
    return null
  }
}

// <home>/config/magpie/update-fetched.json: { at } - when a download finished.
export function readFetchedAt(home) {
  const raw = readJsonSafe(path.join(home, 'config', 'magpie', 'update-fetched.json'))
  const at = raw && typeof raw.at === 'string' ? Date.parse(raw.at) : NaN
  return Number.isFinite(at) ? at : null
}

// <home>/config/magpie/update-behind.json: { base, hushed, urgent }
export function readUrgentVersion(home) {
  const raw = readJsonSafe(path.join(home, 'config', 'magpie', 'update-behind.json'))
  return raw && typeof raw.urgent === 'string' && raw.urgent ? raw.urgent : null
}

// Where the engine keeps a downloaded-but-not-yet-installed update: a
// `<id>/magpie-*.exe.new` file under the app's local data dir. The plugin
// overrides HOME/LOCALAPPDATA for the child, so the agent-home mirror is
// authoritative; the platform list is best-effort.
export function updateDirCandidates(home, platform = process.platform) {
  const local = path.join(home, 'agent-home', 'AppData', 'Local')
  if (platform === 'win32') return [path.join(local, 'magpie', 'update')]
  if (platform === 'darwin') {
    return [
      path.join(home, 'agent-home', 'Library', 'Caches', 'magpie', 'update'),
      path.join(home, 'agent-home', 'Library', 'Application Support', 'magpie', 'update'),
    ]
  }
  return [
    path.join(home, 'agent-home', '.cache', 'magpie', 'update'),
    path.join(home, 'agent-home', '.local', 'share', 'magpie', 'update'),
  ]
}

// The newest `.new` download file, or null. Size growth between samples is
// the most reliable "download is making progress" signal.
export function readUpdateArtifacts(home, platform = process.platform) {
  let best = null
  for (const dir of updateDirCandidates(home, platform)) {
    let ids = []
    try {
      ids = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch { continue }
    for (const id of ids) {
      let names = []
      try { names = readdirSync(path.join(dir, id)) } catch { continue }
      for (const name of names) {
        if (!name.endsWith('.new')) continue
        try {
          const file = path.join(dir, id, name)
          const st = statSync(file)
          const item = { file, bytes: st.size, mtimeMs: st.mtimeMs }
          if (!best || item.mtimeMs > best.mtimeMs) best = item
        } catch { }
      }
    }
  }
  return best
}

// Shape of the engine's GET /api/update (internal/gui/update.go updateJSON).
// Only the fields used here are normalized; anything unexpected is dropped.
export function normalizeUpdater(body) {
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0)
  return {
    state: typeof body?.state === 'string' ? body.state : '',
    step: typeof body?.step === 'string' ? body.step : '',
    current: typeof body?.current === 'string' ? body.current : '',
    latest: typeof body?.latest === 'string' ? body.latest : '',
    done: num(body?.done),
    total: num(body?.total) || num(body?.size),
    speed: num(body?.speed),
    error: typeof body?.error === 'string' ? body.error : '',
    network: Boolean(body?.network),
    retry: Boolean(body?.retry),
  }
}

export async function readUpdaterState(webBase, cookie, { fetchImpl = fetch, timeoutMs = 1500 } = {}) {
  if (!webBase) return null
  try {
    const res = await fetchImpl(`${webBase}/api/update`, {
      headers: { cookie, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const body = await res.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    return normalizeUpdater(body)
  } catch {
    return null
  }
}

export function isUpdatingState(updater) {
  return Boolean(updater && (updater.state === 'downloading' || updater.state === 'ready'))
}

// Whether the engine looks busy with a self-update right now. Any one of
// these is enough to stop treating a slow start as a failure.
export function isUpdatingSignal({ updater, artifact, urgent, fetchedAtMs, now = Date.now() } = {}) {
  if (isUpdatingState(updater)) return true
  if (artifact && now - artifact.mtimeMs < RECENT_UPDATE_MS) return true
  if (urgent && fetchedAtMs && now - fetchedAtMs < RECENT_FETCH_MS) return true
  return false
}

// One sampling pass over the engine's web API and its data dir.
export async function sampleUpdateSignals({ home, webBase, cookie, fetchImpl, timeoutMs = 1500, platform = process.platform, now = Date.now() }) {
  const updater = webBase ? await readUpdaterState(webBase, cookie, { fetchImpl, timeoutMs }) : null
  const artifact = readUpdateArtifacts(home, platform)
  const urgent = readUrgentVersion(home)
  const fetchedAtMs = readFetchedAt(home)
  const gateway = readGatewayInfo(home)
  const updating = isUpdatingSignal({ updater, artifact, urgent, fetchedAtMs, now })
  return { updater, artifact, urgent, fetchedAtMs, gateway, updating }
}

// The progress object the plugin exposes to the UI. `done` prefers the
// engine's own count and falls back to the .new file size; `total` is the
// engine's total (0 when unknown).
export function buildProgress({ updater, artifact, urgent } = {}) {
  const u = updater || {}
  let done = Number.isFinite(u.done) && u.done > 0 ? u.done : 0
  if (artifact && Number.isFinite(artifact.bytes) && artifact.bytes > done) done = artifact.bytes
  let total = Number.isFinite(u.total) && u.total > 0 ? u.total : 0
  if (u.state === 'ready' && done > total) total = done
  const speed = Number.isFinite(u.speed) && u.speed > 0 ? u.speed : 0
  const percent = total > 0 ? Math.min(100, Math.round((done / total) * 1000) / 10) : null
  const etaSec = speed > 0 && total > done ? Math.ceil((total - done) / speed) : null
  return {
    state: typeof u.state === 'string' ? u.state : '',
    step: typeof u.step === 'string' ? u.step : '',
    version: (typeof u.latest === 'string' && u.latest) || urgent || '',
    done,
    total,
    percent,
    speedBps: speed,
    etaSec,
  }
}

// A compact key that changes whenever something measurable progressed.
export function progressKey(progress, signals = {}) {
  return [
    progress?.state || '',
    progress?.step || '',
    progress?.done || 0,
    progress?.total || 0,
    signals.gateway?.pid || '',
    signals.gateway?.version || '',
  ].join('|')
}
