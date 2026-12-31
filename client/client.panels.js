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

    function formatBytes(n) {
      const v = Number(n) || 0
      if (v < 1024) return `${Math.round(v)} B`
      if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
      if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`
      return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    function formatSeconds(sec) {
      const total = Math.max(0, Math.round(Number(sec) || 0))
      if (total < 60) return `${total}s`
      const m = Math.floor(total / 60)
      const r = total % 60
      return r ? `${m}m ${r}s` : `${m}m`
    }

    // Live progress for a starting engine: covers a normal start, an engine
    // self-update download (percent / bytes / speed / ETA / step), a stalled
    // download warning and the scheduled retry countdown.
    function EngineProgress({ info }) {
      const t = state.t
      const phase = info?.phase || 'starting'
      const up = info?.update || null
      const retry = info?.retry || null
      const updating = phase === 'updating'
      const version = up && up.version ? up.version : ''
      let title
      if (phase === 'updating') title = version ? t('panel.updating', { version }) : t('panel.updatingUnknown')
      else if (phase === 'verifying') title = t('panel.verifying')
      else if (phase === 'restarting') title = t('panel.restarting')
      else title = t('panel.starting')
      const percent = up && typeof up.percent === 'number' ? up.percent : null
      const bytes = up && up.done > 0
        ? (up.total > 0
            ? t('panel.progressBytes', { done: formatBytes(up.done), total: formatBytes(up.total) })
            : t('panel.progressBytesUnknown', { done: formatBytes(up.done) }))
        : null
      const speed = up && up.speedBps > 0 ? t('panel.progressSpeed', { speed: formatBytes(up.speedBps) }) : null
      const eta = up && up.etaSec ? t('panel.progressEta', { eta: formatSeconds(up.etaSec) }) : null
      const stepKey = up && up.step ? 'panel.step.' + up.step : ''
      const step = stepKey ? t('panel.stepLabel', { step: t(stepKey) }) : null
      const stalled = Boolean(up && up.stalled)
      const stalledMs = up && Number(up.stalledMs) > 0 ? Number(up.stalledMs) : 0
      const ageText = updating && up
        ? (stalled
            ? t('panel.progressStalled', { seconds: Math.max(1, Math.round(stalledMs / 1000)) })
            : t('panel.progressIdle', { seconds: Math.round(stalledMs / 1000) }))
        : null
      const retryText = retry && retry.nextRetryAt
        ? t('panel.retrying', { seconds: Math.max(0, Math.ceil((retry.nextRetryAt - Date.now()) / 1000)), attempt: (Number(retry.attempt) || 0) + 1 })
        : null
      const subRight = [speed, eta].filter(Boolean).join(' · ')
      return h('div', { className: 'dsh-magpie-center' },
        h('div', { className: 'dsh-magpie-progress dsh-magpie-progress--engine' },
          h('div', { className: 'dsh-magpie-progress__meta' },
            h('span', { className: 'dsh-magpie-progress__title' }, title),
            percent !== null ? h('span', {}, `${percent}%`) : null,
          ),
          h('div', { className: 'dsh-magpie-progress__track' },
            h('div', {
              className: 'dsh-magpie-progress__fill' + (percent === null ? ' dsh-magpie-progress__fill--indeterminate' : ''),
              style: percent === null ? undefined : { width: `${percent}%` },
            }),
          ),
          bytes || subRight
            ? h('div', { className: 'dsh-magpie-progress__meta' }, h('span', {}, bytes || ''), h('span', {}, subRight))
            : null,
          step ? h('div', { className: 'dsh-magpie-progress__meta' }, h('span', {}, step)) : null,
          ageText ? h('div', { className: 'dsh-magpie-progress__age', 'data-tone': stalled ? 'warn' : 'normal' }, ageText) : null,
          retryText ? h('div', { className: 'dsh-magpie-progress__retry' }, retryText) : null,
        ),
      )
    }

    function WorkbenchPanel() {
      const [url, setUrl] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [panelState, setPanelState] = React.useState('checking')
      const [info, setInfo] = React.useState(null)
      const detachRef = React.useRef(null)
      const urlRef = React.useRef(null)
      const kickedRef = React.useRef(false)

      React.useEffect(() => () => {
        if (detachRef.current) detachRef.current()
      }, [])

      function kickStart() {
        if (kickedRef.current) return
        kickedRef.current = true
        // Fire and forget: the request waits for the supervised start; the
        // poll below renders its progress from /install/status meanwhile.
        void fetch(constants.API_BASE + '/start', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: '{}',
        }).catch(() => { })
      }

      React.useEffect(() => {
        let alive = true
        let timer = null
        let stopped = false

        async function openGui() {
          try {
            const data = await fetch(constants.GUI_API, { headers: { accept: 'application/json' } }).then(api.readApi)
            if (!alive) return
            if (data.ok && data.url) {
              urlRef.current = data.url
              setUrl(data.url)
              setError(null)
              setPanelState('ready')
              stopped = true
              void status.refreshStatus(() => alive)
            } else {
              throw new Error(data.error || state.t('panel.startFailed'))
            }
          } catch (err) {
            if (!alive) return
            setError(api.errText(err))
          }
        }

        async function poll() {
          if (!alive) return
          try {
            const st = await api.apiGet('/install/status')
            if (!alive) return
            setInfo(st)
            status.publishStatus(st, !st || st.ok === false)
            if (!st.ok) throw new Error(st.error || state.t('error.statusFailed'))
            if (!st.installed) {
              setPanelState('need-install')
              stopped = true
              return
            }
            if (st.engineState === 'ready') {
              setPanelState('ready')
              setError(null)
              if (!urlRef.current) await openGui()
              return
            }
            const autoRetryPending = Boolean(st.retry && st.retry.nextRetryAt)
            if (st.engineState === 'error' && !autoRetryPending) {
              // Terminal failure or the retry budget is exhausted: show the
              // real error and a manual retry instead of a spinner.
              setPanelState('error')
              setError(st.error ? String(st.error) : state.t('panel.startFailed'))
              return
            }
            setPanelState('starting')
            setError(null)
            if (st.engineState === 'stopped') kickStart()
          } catch (err) {
            if (!alive) return
            setError(api.errText(err))
          } finally {
            if (alive && !stopped) timer = setTimeout(() => { void poll() }, 1000)
          }
        }
        void poll()
        return () => { alive = false; if (timer) clearTimeout(timer) }
      }, [])

      function retryNow() {
        kickedRef.current = false
        setError(null)
        setPanelState('starting')
        kickStart()
      }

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
                  onClick: appearance.openSettingsPanel,
                }, state.t('panel.needInstallAction')),
              )
            : panelState === 'checking'
              ? h('div', { className: 'dsh-magpie-center' }, state.t('panel.checking'))
              : panelState === 'error'
                ? h('div', { className: 'dsh-magpie-center' },
                    h('div', {}, state.t('panel.startFailed')),
                    h('button', {
                      className: styles.btnClass('primary', 'md'),
                      style: { marginTop: '4px' },
                      onClick: retryNow,
                    }, state.t('panel.retry')),
                  )
                : h(EngineProgress, { info }),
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

    return { WorkbenchPanel, SettingsPanel, EngineProgress }
  },
})
