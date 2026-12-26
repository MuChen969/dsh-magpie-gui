const GENERATION_KEY = Symbol.for('dsh-magpie-gui.instanceGeneration')
const generationState = globalThis[GENERATION_KEY] ?? (globalThis[GENERATION_KEY] = { n: 0 })

export function beginPluginInstance() {
  generationState.n++
  return generationState.n
}

export function currentPluginGeneration() {
  return generationState.n
}
