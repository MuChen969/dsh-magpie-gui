import { rm } from 'node:fs/promises'
import { REMOVE_DIR_ATTEMPTS, REMOVE_DIR_RETRY_DELAY_MS } from './host-constants.js'

export async function removeDirWithRetry(dir) {
  let lastError = null
  for (let attempt = 0; attempt < REMOVE_DIR_ATTEMPTS; attempt++) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      return null
    } catch (error) {
      lastError = error
      if (attempt < REMOVE_DIR_ATTEMPTS - 1) {
        await new Promise((resolve) => setTimeout(resolve, REMOVE_DIR_RETRY_DELAY_MS))
      }
    }
  }
  return lastError
}
