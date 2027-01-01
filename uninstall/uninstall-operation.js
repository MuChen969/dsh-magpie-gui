import { BUNDLE_PACKAGE } from './uninstall-constants.js'

export function operationKind(op, target) {
  if (op.reason === 'remove' && op.stage === 'remove' && target === BUNDLE_PACKAGE) return 'remove'
  if (op.reason === 'install' && (target === '' || target === BUNDLE_PACKAGE)) return 'install'
  return null
}
