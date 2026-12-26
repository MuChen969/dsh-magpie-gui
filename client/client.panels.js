window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.panels.js',
  deps: ['./client.state.js', './client.constants.js', './client.icons.js', './client.styles.js', './client.api.js', './client.status.js', './client.appearance.js', './client.install-card.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.state.js')
    const constants = require('./client.constants.js')
    const icons = require('./client.icons.js')
    const styles = require('./client.styles.js')
    const api = require('./client.api.js')
    const status = require('./client.status.js')
    const appearance = require('./client.appearance.js')
    const installCard = require('./client.install-card.js')

    function WorkbenchPanel() {
      const [url, setUrl] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [panelState, setPanelState] = React.useState('checking')
      const detachRef = React.useRef(null)

      React.useEffect(() => () => {
        if (detachRef.current) detachRef.current()
      }, [])

      function openInstallPage() {
        appearance.openSettingsPanel()
      }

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
        h('div', { className: 'dsh-magpie-toolbar' },
          constants.UI.Button
            ? h(constants.UI.Button, {
                variant: 'toolbar',
                size: 'sm',
                icon: h(icons.GearGlyph, { size: 16 }),
                onClick: appearance.openSettingsPanel,
                'aria-label': state.t('panel.settings'),
              }, state.t('panel.settings'))
            : h('button', {
                className: styles.btnClass('ghost', 'sm'),
                onClick: appearance.openSettingsPanel,
              }, h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                h(icons.GearGlyph, { size: 14 }), state.t('panel.settings'))),
        ),
        error ? h('div', { className: 'dsh-magpie-notice dsh-magpie-notice--banner', 'data-tone': 'error', role: 'alert' }, error) : null,
        url
          ? h('iframe', {
              style: { flex: 1, width: '100%', border: 0, background: 'var(--dsw-alias-bg-base)' },
              ref: (node) => {
                if (detachRef.current) detachRef.current()
                detachRef.current = null
                if (node) detachRef.current = appearance.attachFrame(node.contentWindow)
              },
              onLoad: (event) => {
                if (detachRef.current) detachRef.current()
                detachRef.current = appearance.attachFrame(event.currentTarget.contentWindow)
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
                h('button', {
                  className: styles.btnClass('primary', 'md'),
                  style: { marginTop: '4px' },
                  onClick: openInstallPage,
                }, state.t('panel.needInstallAction')),
              )
            : panelState === 'checking'
              ? h('div', { className: 'dsh-magpie-center' }, state.t('panel.checking'))
              : error
                ? h('div', { className: 'dsh-magpie-center' }, state.t('panel.startFailed'))
                : h('div', { className: 'dsh-magpie-center' }, state.t('panel.starting')),
      )
    }

    function SettingsPanel() {
      return h(
        'div',
        { className: 'dsh-magpie-workbench' },
        h(styles.Styles),
        h('div', { className: 'dsh-magpie-toolbar' },
          constants.UI.Button
            ? h(constants.UI.Button, {
                variant: 'toolbar',
                size: 'sm',
                icon: h(icons.GearGlyph, { size: 16 }),
                onClick: appearance.openWorkbenchPanel,
                'aria-label': state.t('panel.back'),
              }, state.t('panel.back'))
            : h('button', {
                className: styles.btnClass('ghost', 'sm'),
                onClick: appearance.openWorkbenchPanel,
              }, h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                h(icons.GearGlyph, { size: 14 }), state.t('panel.back'))),
        ),
        h('div', { className: 'dsh-magpie-view' }, h(installCard.InstallCard)),
      )
    }

    return { WorkbenchPanel, SettingsPanel }
  },
})
