import { BUNDLE_PACKAGE } from './constants.js'

export function operationKind(op, target) {
  if (op.reason === 'remove' && op.stage === 'remove' && target === BUNDLE_PACKAGE) return 'remove'
  if (op.reason === 'install' && (target === '' || target.includes(BUNDLE_PACKAGE))) return 'install'
  return null
}
