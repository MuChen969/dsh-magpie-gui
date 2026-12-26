window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  deps: ['./client.state.js', './client.constants.js', './client.locale.js', './client.icons.js', './client.styles.js', './client.api.js', './client.appearance.js', './client.status.js', './client.dialog.js', './client.install-card.js', './client.panels.js'],
  factory(require) {
    const state = require('./client.state.js')
    const constants = require('./client.constants.js')
    const { zh, en } = require('./client.locale.js')
    const appearance = require('./client.appearance.js')
    const status = require('./client.status.js')
    const panels = require('./client.panels.js')

    return {
      inject: ['slots', 'locale', 'theme', 'layout'],
      apply(ctx) {
        state.layout = ctx.layout || null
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
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            { name: 'main', key: constants.SETTINGS_PANEL_ID },
            panels.SettingsPanel,
          ),
        )
      },
    }
  },
})
