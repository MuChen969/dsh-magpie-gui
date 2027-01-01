window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.appearance-bridge.js',
  deps: ['./client.shared-state.js', './client.ui-constants.js'],
  factory(require) {
    const state = require('./client.shared-state.js')
    const constants = require('./client.ui-constants.js')

    function themeFromSnapshot(snapshot) {
      const scheme = snapshot?.active?.colorScheme
      return scheme === 'dark' || scheme === 'light' ? scheme : null
    }
    function localeFromSnapshot(snapshot) {
      return typeof snapshot?.active === 'string' && snapshot.active ? snapshot.active : null
    }

    function readTheme(ctx) {
      try {
        return themeFromSnapshot(ctx.theme.getTheme())
      } catch {
        return null
      }
    }

    function readLocale(ctx) {
      try {
        return localeFromSnapshot(ctx.locale.getSnapshot())
      } catch {
        return null
      }
    }

    function publishAppearance(ctx, patch) {
      Object.assign(state.appearance, patch)
      const message = { channel: constants.BRIDGE_CHANNEL, theme: state.appearance.theme, locale: state.appearance.locale }
      for (const win of state.frameWindows) {
        try { win.postMessage(message, '*') } catch { }
      }
    }

    function attachFrame(contentWindow) {
      if (!contentWindow) return () => {}
      state.frameWindows.add(contentWindow)
      try { contentWindow.postMessage({ channel: constants.BRIDGE_CHANNEL, theme: state.appearance.theme, locale: state.appearance.locale }, '*') } catch { }
      return () => state.frameWindows.delete(contentWindow)
    }

    return { themeFromSnapshot, localeFromSnapshot, readTheme, readLocale, publishAppearance, attachFrame }
  },
})
