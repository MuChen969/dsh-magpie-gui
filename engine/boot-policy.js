// Tunables for the engine startup supervisor. Kept in one place so tests can
// shrink them and the defaults are easy to review.
//
//  - baseIdleTimeoutMs: how long a start may go without any measurable
//    progress while no update signal is present (same as the old 20s window).
//  - updateIdleTimeoutMs: how long the engine may go without progress while
//    an update signal is present (downloading / staged / urgent pending).
//    Reset only by real progress, so a stalled download is still caught.
//  - hardCapMs: absolute ceiling for one start attempt, whatever the signals.
//  - stallWarnMs: after this long without progress during an update the UI
//    shows a stalled warning (the plugin keeps waiting until
//    updateIdleTimeoutMs).
//  - verifyGraceMs: how long a hash mismatch that looks like a just-swapped
//    self-update may take to be confirmed against the official SHA256SUMS.
export const DEFAULT_BOOT_POLICY = {
  maxAttempts: 3,
  readyPollMs: 150,
  signalPollMs: 1000,
  baseIdleTimeoutMs: 20000,
  updateIdleTimeoutMs: 120000,
  hardCapMs: 15 * 60 * 1000,
  stallWarnMs: 15000,
  verifyGraceMs: 60000,
  verifyPollMs: 1500,
  stopGraceMs: 3000,
  replacementWaitMs: 4000,
  probeTimeoutMs: 1500,
  logMaxBytes: 4 * 1024 * 1024,
  logKeepFiles: 8,
}

export function resolveBootPolicy(overrides) {
  return { ...DEFAULT_BOOT_POLICY, ...(overrides || {}) }
}
