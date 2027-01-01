window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.settings-card.js',
  deps: ['./client.shared-state.js', './client.ui-constants.js', './client.icon-components.js', './client.style-definitions.js', './client.uninstall-dialog.js', './client.settings-controller.js', './client.engine-status-section.js', './client.mirror-settings-section.js', './client.engine-actions-section.js'],
  factory(require) {
    const h = require('react').createElement
    const state = require('./client.shared-state.js')
    const constants = require('./client.ui-constants.js')
    const icons = require('./client.icon-components.js')
    const styles = require('./client.style-definitions.js')
    const dialog = require('./client.uninstall-dialog.js')
    const controller = require('./client.settings-controller.js')
    const engineStatus = require('./client.engine-status-section.js')
    const mirrorSection = require('./client.mirror-settings-section.js')
    const engineActions = require('./client.engine-actions-section.js')

    function InstallCard({ embedded = false } = {}) {
      const c = controller.useEngineSettingsController()
      const btnContent = (key, text) => c.busy === key ? h('span', {}, h(icons.Spinner, { small: true }), text) : text
      const btnIcon = (kind, size = 16) => {
        if (kind === 'download') return constants.UI.icons.download ? h(constants.UI.icons.download, { size }) : null
        if (kind === 'trash') return constants.UI.icons.trash ? h(constants.UI.icons.trash, { size }) : h(icons.TrashIcon, { size: size - 2 })
        if (kind === 'power') return h(icons.PowerGlyph, { size })
        return null
      }
      const btnLabel = (kind, content) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
        btnIcon(kind),
        content,
      )
      const dim = (key) => (c.busy && c.busy !== key ? { opacity: 0.4 } : undefined)
      const statusTag = (tone, text) => constants.UI.Tag
        ? h(constants.UI.Tag, { tone }, text)
        : h('span', { className: 'dsh-magpie-tag', 'data-tone': tone }, text)

      return h(
        'div',
        { className: 'nset-page' },
        h(styles.Styles),

        embedded
          ? null
          : h('div', { className: 'nset-section' },
              h('h2', { className: 'nset-title' }, state.t('card.title')),
            ),

        h(engineStatus.EngineStatusSection, { info: c.info, statusTag }),
        h(mirrorSection.MirrorSection, {
          info: c.info, mirror: c.mirror, busy: c.busy, statusTag, dim,
          onEdit: c.setMirror, onSave: c.onSave, buttonContent: btnContent,
        }),
        h(engineActions.EngineActionsSection, {
          info: c.info, busy: c.busy, dim, buttonContent: btnContent, buttonLabel: btnLabel,
          onInstall: c.onInstall, onToggleEngine: c.onToggleEngine, onUninstallEngine: c.onUninstallEngine,
        }),

        c.toast
          ? h('div', {
              role: 'status',
              className: 'dsh-magpie-toast',
              'data-kind': c.toast.kind === 'error' ? 'error' : c.toast.kind === 'success' ? 'success' : 'info',
            }, c.toast.text)
          : null,
        c.confirmUninstall
          ? h(dialog.UninstallEngineDialog, {
              onCancel: () => c.setConfirmUninstall(false),
              onConfirm: c.doUninstallEngine,
              busy: c.busy === 'uninstall-engine',
            })
          : null,
      )
    }

    return { InstallCard }
  },
})
