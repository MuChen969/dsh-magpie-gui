window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.engine-actions-section.js',
  deps: ['./client.shared-state.js', './client.style-definitions.js'],
  factory(require) {
    const h = require('react').createElement
    const state = require('./client.shared-state.js')
    const styles = require('./client.style-definitions.js')

    function EngineActionsSection({ info, busy, dim, buttonContent, buttonLabel, onInstall, onToggleEngine, onUninstallEngine }) {
      const installed = Boolean(info?.installed)
      const installing = Boolean(info?.install?.installing)
      return h('div', { className: 'nset-section' },
        h('div', { className: 'nset-group' },
          h('h3', { className: 'nset-group-title' }, state.t('card.actionsTitle')),
          h('div', { className: 'nset-card' },
            h('div', { className: 'nset-row' },
              h('div', { className: 'nset-row-text' },
                h('span', { className: 'nset-row-title' }, state.t('card.install')),
                h('span', { className: 'nset-row-desc' }, state.t('card.installHint')),
              ),
              h('button', {
                className: styles.btnClass('primary', 'md'),
                style: dim('install'), disabled: Boolean(busy) || installing || installed, onClick: onInstall,
                title: installed ? state.t('card.installDisabled') : undefined,
              }, buttonLabel('download', buttonContent('install', installing ? state.t('card.installing') : state.t('card.install')))),
            ),
            h('div', { className: 'nset-row' },
              h('div', { className: 'nset-row-text' },
                h('span', { className: 'nset-row-title' }, state.t('card.toggleEngine')),
                h('span', { className: 'nset-row-desc' }, state.t('card.toggleEngineHint')),
              ),
              h('button', {
                className: styles.btnClass('outline', 'md'),
                style: dim('engine'), disabled: Boolean(busy) || !installed, onClick: onToggleEngine,
              }, buttonLabel('power', buttonContent('engine', info?.engineState === 'ready' ? state.t('card.stop') : state.t('card.start')))),
            ),
            h('div', { className: 'nset-row' },
              h('div', { className: 'nset-row-text' },
                h('span', { className: 'nset-row-title' }, state.t('card.uninstall')),
                h('span', { className: 'nset-row-desc' }, state.t('card.uninstallHint')),
              ),
              h('button', {
                className: styles.btnClass('outline', 'md', 'danger'),
                style: dim('uninstall-engine'), disabled: Boolean(busy) || (!installed && !installing),
                'aria-label': state.t('card.uninstall'), onClick: onUninstallEngine,
              }, buttonLabel('trash', buttonContent('uninstall-engine', state.t('card.uninstall')))),
            ),
          ),
        ),
      )
    }

    return { EngineActionsSection }
  },
})
