window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  deps: ['./client.shared-state.js', './client.ui-constants.js', './client.localization.js', './client.icon-components.js', './client.style-definitions.js', './client.backend-api.js', './client.appearance-bridge.js', './client.status-indicator.js', './client.uninstall-dialog.js', './client.settings-card.js', './client.bundle-settings-page.js', './client.workbench-panels.js'],
  factory(require) {
    const state = require('./client.shared-state.js')
    const constants = require('./client.ui-constants.js')
    const { zh, en } = require('./client.localization.js')
    const appearance = require('./client.appearance-bridge.js')
    const status = require('./client.status-indicator.js')
    const bundleSettings = require('./client.bundle-settings-page.js')
    const panels = require('./client.workbench-panels.js')

    return {
      inject: ['slots', 'locale', 'theme'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(constants.LOCALE_NS, { zh, en }), 'dsh-magpie: dictionaries')
        state.t = ctx.locale.bind(constants.LOCALE_NS)

        appearance.publishAppearance(ctx, { theme: appearance.readTheme(ctx), locale: appearance.readLocale(ctx) })
        ctx.effect(() => ctx.on('theme/change', (snapshot) => {
          appearance.publishAppearance(ctx, { theme: appearance.themeFromSnapshot(snapshot) })
        }), 'dsh-magpie: theme bridge')
        ctx.effect(() => ctx.on('locale/change', (snapshot) => {
          appearance.publishAppearance(ctx, { locale: appearance.localeFromSnapshot(snapshot) })
        }), 'dsh-magpie: locale bridge')
        ctx.effect(() => {
          const onMessage = (event) => {
            if (!state.frameWindows.has(event.source)) return
            const data = event.data
            if (!data || data.channel !== `${constants.BRIDGE_CHANNEL}:ready`) return
            appearance.publishAppearance(ctx, {})
          }
          window.addEventListener('message', onMessage)
          return () => window.removeEventListener('message', onMessage)
        }, 'dsh-magpie: iframe appearance handshake')

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: constants.PANEL_ID, order: 8, label: () => state.t('panel.title') },
            status.StatusAwareIcon,
          ),
        )
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            { name: 'main', key: constants.PANEL_ID },
            panels.WorkbenchPanel,
          ),
        )
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            { name: 'plugins.bundle.config', key: constants.BUNDLE_PACKAGE },
            bundleSettings.BundleConfigView,
          ),
        )
      },
    }
  },
})
