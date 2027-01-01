import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { ENGINE_ADDRESS_FILE } from './engine-constants.js'
import { freePort, portIsFree, readJsonFile } from './shared-utilities.js'

function readPreferredGatewayPort(dataDir) {
  const saved = Number(readJsonFile(path.join(dataDir, ENGINE_ADDRESS_FILE))?.gatewayPort)
  if (Number.isInteger(saved) && saved > 0 && saved <= 65535) return saved
  const gateway = readJsonFile(path.join(dataDir, 'magpie', 'config', 'magpie', 'gateway.json'))
  const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(String(gateway?.addr ?? ''))
  const port = match ? Number(match[1]) : 0
  return port > 0 && port <= 65535 ? port : 0
}

async function saveGatewayPortState(dataDir, port) {
  await fsp.mkdir(dataDir, { recursive: true })
  const file = path.join(dataDir, ENGINE_ADDRESS_FILE)
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, `${JSON.stringify({ gatewayPort: port, updatedAt: new Date().toISOString() })}\n`, { mode: 0o600 })
  await fsp.rename(tmp, file)
}

export async function chooseGatewayPort(dataDir, logger) {
  const preferred = readPreferredGatewayPort(dataDir)
  const port = preferred && await portIsFree(preferred) ? preferred : await freePort()
  try {
    await saveGatewayPortState(dataDir, port)
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not persist gateway port ${port}: ${String(error?.message ?? error)}`)
  }
  return port
}
