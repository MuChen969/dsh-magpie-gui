window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.engine-status-section.js',
  deps: ['./client.shared-state.js', './client.icon-components.js', './client.status-indicator.js', './client.download-progress.js'],
  factory(require) {
    const h = require('react').createElement
    const state = require('./client.shared-state.js')
    const icons = require('./client.icon-components.js')
    const status = require('./client.status-indicator.js')
    const progressView = require('./client.download-progress.js')

    function EngineStatusSection({ info, statusTag }) {
      const installed = Boolean(info?.installed)
      const installing = Boolean(info?.install?.installing)
      const version = info?.version || info?.install?.lastResult?.tag || ''
      const engineState = info?.engineState || 'stopped'
      const running = installed && engineState === 'ready'
      let gatewayHost = ''
      try { gatewayHost = info?.gatewayUrl ? new URL(info.gatewayUrl).host : '' } catch { }
      const statusInfo = status.cardStatus(info, false)
      const statusLabel = state.t(statusInfo.labelKey)

      return h('div', { className: 'nset-section' },
        h('div', { className: 'nset-group' },
          h('h3', { className: 'nset-group-title' }, state.t('card.statusTitle')),
          h('div', { className: 'nset-card' },
            h('div', { className: 'nset-row' },
              h('div', { className: 'nstat', style: { width: '100%' } },
                h('div', { className: 'nstat-main' },
                  h('span', { className: 'nstat-icon', 'data-active': running ? 'true' : 'false' },
                    h(icons.MagpieLogo, { size: 24 }),
                  ),
                  h('div', { className: 'nstat-text' },
                    h('span', { className: 'nstat-name' }, state.t('card.engineName')),
                    h('span', { className: 'nstat-sub' },
                      installed ? state.t('card.engineDesc') : state.t('card.notInstalledShort')),
                    h('span', { className: 'nstat-meta' },
                      h('code', { className: 'nstat-code' }, info?.binaryName || 'magpie'),
                      version ? statusTag('outline', version) : null,
                    ),
                  ),
                  statusTag(statusInfo.tagTone, statusLabel),
                ),
                h('div', { className: 'nstat-strip' },
                  h('div', { className: 'nstat-cell' },
                    h('span', { className: 'nstat-cell-k' }, state.t('card.metaVersion')),
                    h('span', { className: 'nstat-cell-v nstat-cell-v--mono' }, version || '—'),
                  ),
                  h('div', { className: 'nstat-cell' },
                    h('span', { className: 'nstat-cell-k' }, state.t('card.metaGateway')),
                    h('span', { className: 'nstat-cell-v nstat-cell-v--mono' }, gatewayHost || '—'),
                  ),
                  h('div', { className: 'nstat-cell' },
                    h('span', { className: 'nstat-cell-k' }, state.t('card.metaIntegration')),
                    h('span', { className: 'nstat-cell-v' }, state.t('card.metaIntegrationValue')),
                  ),
                ),
              ),
            ),
            info?.detection?.hasDuplicate
              ? h('div', { className: 'nset-row nset-row--stack' },
                  h('div', { className: 'dsh-magpie-notice', 'data-tone': 'warning' },
                    h('div', {}, state.t('card.duplicateTitle')),
                    h('ul', { className: 'dsh-magpie-list' },
                      info.detection.duplicates.map((d, i) =>
                        h('li', { key: i }, `${d.name}${d.detail ? ` — ${d.detail}` : ''}${d.path ? ` (${d.path})` : ''}`)
                      )
                    )
                  )
                )
              : null,
            info?.install?.error
              ? h('div', { className: 'nset-row nset-row--stack' },
                  h('div', { className: 'dsh-magpie-notice', 'data-tone': 'error' }, state.t('card.lastInstallFailed', { error: info.install.error }))
                )
              : null,
            installing
              ? h('div', { className: 'nset-row nset-row--stack' },
                  h(progressView.DownloadProgress, { progress: info?.install?.progress }))
              : null,
          ),
        ),
      )
    }

    return { EngineStatusSection }
  },
})
