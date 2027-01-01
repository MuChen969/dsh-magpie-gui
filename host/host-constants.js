import { homedir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_MIRROR } from './../engine/engine-constants.js'

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')

export const DATA_DIR = join(DSH_HOME, 'Magpie-Engine')
export const SETTINGS_FILE = join(DSH_HOME, 'dsh-magpie-settings.json')
export const DEFAULT_SETTINGS = { mirror: DEFAULT_MIRROR }

export const REMOVE_DIR_ATTEMPTS = 10
export const REMOVE_DIR_RETRY_DELAY_MS = 300
export const DENY_HEADERS = { 'cache-control': 'no-store' }
export const AUTO_START_MAX_ATTEMPTS = 8
export const AUTO_START_RETRY_DELAYS_MS = [1000, 2000, 3000, 4000, 5000, 5000, 5000]
export const TRANSIENT_AUTO_START_FAILURE = /another DSH process .* is already using the embedded Magpie engine|could not acquire the embedded Magpie engine lock|stale Magpie engine process\(es\)|engine process \d+ is still running after termination|Magpie engine did not become ready in time|Magpie engine update stalled|Magpie engine exited during startup/
export const MAX_BODY_BYTES = 1024 * 1024
export const MAX_DIAG_BYTES = 2 * 1024 * 1024
export const DIAG_FILE = join(DATA_DIR, 'host-diag.log')
