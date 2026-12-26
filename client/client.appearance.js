window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.appearance.js',
  deps: ['./client.state.js', './client.constants.js'],
  factory(require) {
    const state = require('./client.state.js')
    const constants = require('./client.constants.js')

    function openPanel(id) {
      try { state.layout?.selectPanel?.(id) } catch { }
    }
    function openSettingsPanel() { openPanel(constants.SETTINGS_PANEL_ID) }
    function openWorkbenchPanel() { openPanel(constants.PANEL_ID) }
    function themeFromSnapshot(snapshot) {
      const scheme = snapshot?.active?.colorScheme
      return scheme === 'dark' || scheme === 'light' ? scheme : null
    }
    function localeFromSnapshot(snapshot) {
      return typeof snapshot?.active === 'string' && snapshot.active ? snapshot.active : null
    }

    function readTheme(ctx) {
      try {
        return themeFromSnapshot(ctx.get('theme')?.getTheme?.())
      } catch {
        return null
      }
    }

    function readLocale(ctx) {
      try {
        return localeFromSnapshot(ctx.get('locale')?.getSnapshot?.())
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

    return { openPanel, openSettingsPanel, openWorkbenchPanel, themeFromSnapshot, localeFromSnapshot, readTheme, readLocale, publishAppearance, attachFrame }
  },
})
