window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.workbench-panels.js',
  deps: ['./client.shared-state.js', './client.ui-constants.js', './client.style-definitions.js', './client.backend-api.js', './client.status-indicator.js', './client.appearance-bridge.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.shared-state.js')
    const constants = require('./client.ui-constants.js')
    const styles = require('./client.style-definitions.js')
    const api = require('./client.backend-api.js')
    const status = require('./client.status-indicator.js')
    const appearance = require('./client.appearance-bridge.js')

    function WorkbenchPanel() {
      const [url, setUrl] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [panelState, setPanelState] = React.useState('checking')
      const detachRef = React.useRef(null)

      React.useEffect(() => () => {
        if (detachRef.current) detachRef.current()
      }, [])

      React.useEffect(() => {
        let alive = true
        api.apiGet('/install/status').then((info) => {
          if (!alive) return
          status.publishStatus(info, !info || info.ok === false)
          if (!info.ok) throw new Error(info.error || state.t('error.statusFailed'))
          if (!info.installed) {
            setPanelState('need-install')
            return
          }
          setPanelState('starting')
          status.publishTransient('starting')
          return fetch(constants.GUI_API, { headers: { accept: 'application/json' } })
            .then(api.readApi)
            .then((data) => {
              if (!alive) return
              if (data.ok && data.url) {
                setUrl(data.url)
                setError(null)
                setPanelState('ready')
                void status.refreshStatus(() => alive)
              } else {
                throw new Error(data.error || state.t('panel.startFailed'))
              }
            })
        }).catch((err) => {
          if (!alive) return
          setError(api.errText(err))
          // Drop the optimistic "starting" state so the sidebar shows the real state.
          void status.refreshStatus(() => alive)
        })
        return () => { alive = false }
      }, [])

      return h(
        'div',
        { className: 'dsh-magpie-workbench' },
        h(styles.Styles),
        error ? h('div', { className: 'dsh-magpie-notice dsh-magpie-notice--banner', 'data-tone': 'error', role: 'alert' }, error) : null,
        url
          ? h('iframe', {
              style: { flex: 1, width: '100%', border: 0, background: 'var(--dsw-alias-bg-base)' },
              ref: (node) => {
                if (detachRef.current) detachRef.current()
                detachRef.current = null
                if (node) detachRef.current = appearance.attachFrame(node.contentWindow)
              },
              src: url,
              title: state.t('panel.title'),
              sandbox: 'allow-same-origin allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox',
              allow: 'clipboard-read; clipboard-write; fullscreen',
            })
          : panelState === 'need-install'
            ? h('div', { className: 'dsh-magpie-center' },
                h('div', { className: 'dsh-magpie-section__title' }, state.t('panel.needInstallTitle')),
                h('div', { className: 'dsh-magpie-section__desc', style: { maxWidth: '360px' } },
                  state.t('panel.needInstallDesc')),
              )
            : panelState === 'checking'
              ? h('div', { className: 'dsh-magpie-center' }, state.t('panel.checking'))
              : error
                ? h('div', { className: 'dsh-magpie-center' }, state.t('panel.startFailed'))
                : h('div', { className: 'dsh-magpie-center' }, state.t('panel.starting')),
      )
    }

    return { WorkbenchPanel }
  },
})
