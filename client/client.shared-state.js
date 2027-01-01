window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.shared-state.js',
  factory() {
    return {
      t: (key) => key,
      appearance: { theme: null, locale: null },
      frameWindows: new Set(),
      statusState: { snapshot: null, failed: false, listeners: new Set(), transientUntil: 0 },
    }
  },
})
