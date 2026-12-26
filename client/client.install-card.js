window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.install-card.js',
  deps: ['./client.state.js', './client.constants.js', './client.icons.js', './client.styles.js', './client.api.js', './client.status.js', './client.dialog.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.state.js')
    const constants = require('./client.constants.js')
    const icons = require('./client.icons.js')
    const styles = require('./client.styles.js')
    const api = require('./client.api.js')
    const status = require('./client.status.js')
    const dialog = require('./client.dialog.js')

    function DownloadProgress({ progress }) {
      const received = Number(progress?.received) || 0
      const total = Number(progress?.total) || 0
      const ratio = total > 0 ? Math.min(1, received / total) : null
      const mb = (n) => `${(n / 1048576).toFixed(1)} MB`
      const percent = ratio === null ? null : Math.round(ratio * 100)
      return h('div', { className: 'dsh-magpie-progress' },
        h('div', { className: 'dsh-magpie-progress__meta' },
          h('span', {}, state.t('card.downloading')),
          h('span', {}, ratio === null ? mb(received) : `${percent}%  ${mb(received)} / ${mb(total)}`),
        ),
        h('div', { className: 'dsh-magpie-progress__track' },
          h('div', {
            className: 'dsh-magpie-progress__fill' + (ratio === null ? ' dsh-magpie-progress__fill--indeterminate' : ''),
            style: ratio === null ? undefined : { width: `${ratio * 100}%` },
          }),
        ),
      )
    }
    function InstallCard() {
      const [info, setInfo] = React.useState(null)
      const [mirror, setMirror] = React.useState('')
      const [confirmUninstall, setConfirmUninstall] = React.useState(false)
      const [busy, setBusy] = React.useState('')
      const [toast, setToast] = React.useState(null)
      const toastTimer = React.useRef(null)
      const aliveRef = React.useRef(true)
      const refreshSeq = React.useRef(0)

      React.useEffect(() => {
        aliveRef.current = true
        return () => { aliveRef.current = false }
      }, [])

      function notify(kind, text) {
        if (!aliveRef.current) return
        setToast({ kind, text })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToast(null), kind === 'error' ? 6000 : 3500)
      }
      React.useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

      function refresh(options = {}) {
        const { silent = false } = options
        const seq = ++refreshSeq.current
        return api.apiGet('/install/status').then((data) => {
          if (!aliveRef.current || seq !== refreshSeq.current) return null
          if (!data.ok) throw new Error(data.error || state.t('error.statusFailed'))
          setInfo(data)
          status.publishStatus(data, false)
          if (!silent) setMirror(data.settings?.mirror || '')
          if (!silent) notify('info', state.t('card.refreshDone'))
          return data
        }).catch((err) => {
          if (aliveRef.current && seq === refreshSeq.current && !silent) {
            notify('error', state.t('card.refreshFailed', { error: api.errText(err) }))
          }
          return null
        })
      }

      React.useEffect(() => {
        let alive = true
        api.apiGet('/install/status').then((data) => {
          if (!alive) return
          if (data.ok) {
            setInfo(data)
            setMirror(data.settings?.mirror || '')
          } else notify('error', data.error || state.t('error.statusFailed'))
        }).catch((err) => { if (alive) notify('error', api.errText(err)) })
        return () => { alive = false }
      }, [])

      React.useEffect(() => {
        if (!info?.install?.installing) return
        const timer = setInterval(() => { void refresh({ silent: true }) }, 1200)
        return () => clearInterval(timer)
      }, [info?.install?.installing])

      async function withAction(key, fn) {
        setBusy(key)
        try {
          await fn()
        } finally {
          setBusy('')
        }
      }

      async function onInstall() {
        await withAction('install', async () => {
          notify('info', state.t('card.installStarted'))
          try {
            const data = await api.apiPost('/install', {})
            if (!data.ok) throw new Error(data.error || state.t('error.installRequestFailed'))
            await refresh({ silent: true })
            await status.refreshStatus(() => aliveRef.current)
            notify('success', state.t('card.installSubmitted'))
          } catch (err) {
            notify('error', state.t('card.installFailed', { error: api.errText(err) }))
          }
        })
      }

      async function onSave() {
        await withAction('save', async () => {
          try {
            const data = await api.apiPost('/install/config', { mirror })
            if (!data.ok) throw new Error(data.error || state.t('error.saveFailed'))
            const savedMirror = data.settings?.mirror ?? ''
            setMirror(savedMirror)
            await refresh({ silent: true })
            notify('success', savedMirror ? state.t('card.mirrorSaved') : state.t('card.mirrorCleared'))
          } catch (err) {
            notify('error', state.t('card.mirrorSaveFailed', { error: api.errText(err) }))
          }
        })
      }

      async function onToggleEngine() {
        await withAction('engine', async () => {
          const stopping = info?.engineState === 'ready'
          const action = stopping ? 'stop' : 'start'
          notify('info', stopping ? state.t('card.stopping') : state.t('card.startingEngine'))
          status.publishTransient(stopping ? 'stopped' : 'starting')
          try {
            const data = await api.apiPost(`/${action}`, {})
            if (!data.ok) throw new Error(data.error || state.t(action === 'stop' ? 'error.stopFailed' : 'error.startFailed'))
            if (action === 'start' && data.state !== 'ready') {
              const notReady = new Error(state.t('error.startFailed'))
              notReady.code = 'startFailed'
              throw notReady
            }
            await refresh({ silent: true })
            notify('success', stopping ? state.t('card.stopped') : state.t('card.started'))
          } catch (err) {
            await status.refreshStatus(() => aliveRef.current)
            const detail = api.errText(err)
            if (stopping) notify('error', state.t('card.stopFailed', { error: detail }))
            else notify('error', err?.code === 'startFailed' ? detail : state.t('card.startFailed', { error: detail }))
          }
        })
      }

      function onUninstallEngine() {
        setConfirmUninstall(true)
      }

      async function doUninstallEngine() {
        await withAction('uninstall-engine', async () => {
          notify('info', state.t('card.uninstalling'))
          try {
            const data = await api.apiPost('/uninstall-engine', {})
            if (!data.ok) throw new Error(data.error || state.t('error.uninstallFailed'))
            await refresh({ silent: true })
            await status.refreshStatus(() => aliveRef.current)
            notify('success', state.t('card.uninstalled'))
          } catch (err) {
            notify('error', state.t('card.uninstallFailed', { error: api.errText(err) }))
          } finally {
            setConfirmUninstall(false)
          }
        })
      }

      const btnContent = (key, text) => busy === key ? h('span', {}, h(icons.Spinner, { small: true }), text) : text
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
      const dim = (key) => (busy && busy !== key ? { opacity: 0.4 } : undefined)
      const statusTag = (tone, text) => constants.UI.Tag
        ? h(constants.UI.Tag, { tone }, text)
        : h('span', { className: 'dsh-magpie-tag', 'data-tone': tone }, text)

      const installed = Boolean(info?.installed)
      const installing = Boolean(info?.install?.installing)
      const progress = info?.install?.progress
      const version = info?.version || info?.install?.lastResult?.tag || ''
      const engineState = info?.engineState || 'stopped'
      const running = installed && engineState === 'ready'
      const gatewayHost = (() => {
        try { return info?.gatewayUrl ? new URL(info.gatewayUrl).host : '' } catch { return '' }
      })()
      const statusInfo = status.cardStatus(info, false)
      const statusTone = statusInfo.tagTone
      const statusLabel = state.t(statusInfo.labelKey)

      return h(
        'div',
        { className: 'nset-page' },
        h(styles.Styles),

        h('div', { className: 'nset-section' },
          h('h2', { className: 'nset-title' }, state.t('card.title')),
        ),

        h('div', { className: 'nset-section' },
          h('div', { className: 'nset-group' },
            h('h3', { className: 'nset-group-title' }, state.t('card.statusTitle')),
            h('div', { className: 'nset-card' },
              h('div', { className: 'nset-row' },
                h('div', { className: 'nstat' , style: { width: '100%' } },
                  h('div', { className: 'nstat-main' },
                    h('span', { className: 'nstat-icon', 'data-active': running ? 'true' : 'false' },
                      h(icons.MagpieLogo, { size: 24 }),
                    ),
                    h('div', { className: 'nstat-text' },
                      h('span', { className: 'nstat-name' }, state.t('card.engineName')),
                      h('span', { className: 'nstat-sub' },
                        installed ? state.t('card.engineDesc') : state.t('card.notInstalledShort')),
                      h('span', { className: 'nstat-meta' },
                        h('code', { className: 'nstat-code' }, info?.binaryName || 'magpie'),
                        version ? statusTag('outline', version) : null,
                      ),
                    ),
                    statusTag(statusTone, statusLabel),
                  ),
                  h('div', { className: 'nstat-strip' },
                    h('div', { className: 'nstat-cell' },
                      h('span', { className: 'nstat-cell-k' }, state.t('card.metaVersion')),
                      h('span', { className: 'nstat-cell-v nstat-cell-v--mono' }, version || '—'),
                    ),
                    h('div', { className: 'nstat-cell' },
                      h('span', { className: 'nstat-cell-k' }, state.t('card.metaGateway')),
                      h('span', { className: 'nstat-cell-v nstat-cell-v--mono' }, gatewayHost || '—'),
                    ),
                    h('div', { className: 'nstat-cell' },
                      h('span', { className: 'nstat-cell-k' }, state.t('card.metaIntegration')),
                      h('span', { className: 'nstat-cell-v' }, state.t('card.metaIntegrationValue')),
                    ),
                  ),
                ),
              ),
              info?.detection?.hasDuplicate
                ? h('div', { className: 'nset-row nset-row--stack' },
                    h('div', { className: 'dsh-magpie-notice', 'data-tone': 'warning' },
                      h('div', {}, state.t('card.duplicateTitle')),
                      h('ul', { className: 'dsh-magpie-list' },
                        info.detection.duplicates.map((d, i) =>
                          h('li', { key: i }, `${d.name}${d.detail ? ` — ${d.detail}` : ''}${d.path ? ` (${d.path})` : ''}`)
                        )
                      )
                    )
                  )
                : null,
              info?.install?.error
                ? h('div', { className: 'nset-row nset-row--stack' },
                    h('div', { className: 'dsh-magpie-notice', 'data-tone': 'error' }, state.t('card.lastInstallFailed', { error: info.install.error }))
                  )
                : null,
              installing
                ? h('div', { className: 'nset-row nset-row--stack' }, h(DownloadProgress, { progress }))
                : null,
            ),
          ),
        ),

        h('div', { className: 'nset-section' },
          h('div', { className: 'nset-group' },
            h('h3', { className: 'nset-group-title' }, state.t('card.mirrorLabel')),
            h('div', { className: 'nset-card' },
              h('div', { className: 'nset-row nset-row--stack' },
                h('div', { className: 'nset-head' },
                  h('label', { className: 'nset-label' }, state.t('card.mirrorLabel')),
                  (info?.settings?.mirror)
                    ? statusTag('success', state.t('card.mirrorActive'))
                    : null,
                ),
                h('input', {
                  type: 'text',
                  className: 'nset-input',
                  value: mirror,
                  placeholder: state.t('card.mirrorPlaceholder'),
                  onChange: (e) => setMirror(e.target.value),
                  onKeyDown: (e) => { if (e.key === 'Enter' && !busy) void onSave() },
                }),
                h('p', { className: 'nset-hint' }, state.t('card.mirrorHint')),
              ),
              h('div', { className: 'nset-row' },
                h('div', { className: 'nset-row-text' },
                  h('span', { className: 'nset-row-desc' }, state.t('card.mirrorSaveHint')),
                ),
                h('button', {
                  className: styles.btnClass('outline', 'md'),
                  style: dim('save'), disabled: Boolean(busy), onClick: onSave,
                }, btnContent('save', state.t('card.save'))),
              ),
            ),
          ),
        ),

        h('div', { className: 'nset-section' },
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
                }, btnLabel('download', btnContent('install', installing ? state.t('card.installing') : state.t('card.install')))),
              ),
              h('div', { className: 'nset-row' },
                h('div', { className: 'nset-row-text' },
                  h('span', { className: 'nset-row-title' }, state.t('card.toggleEngine')),
                  h('span', { className: 'nset-row-desc' }, state.t('card.toggleEngineHint')),
                ),
                h('button', {
                  className: styles.btnClass('outline', 'md'),
                  style: dim('engine'), disabled: Boolean(busy) || !installed, onClick: onToggleEngine,
                }, btnLabel('power', btnContent('engine', info?.engineState === 'ready' ? state.t('card.stop') : state.t('card.start')))),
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
                }, btnLabel('trash', btnContent('uninstall-engine', state.t('card.uninstall')))),
              ),
            ),
          ),
        ),

        toast
          ? h('div', {
              role: 'status',
              className: 'dsh-magpie-toast',
              'data-kind': toast.kind === 'error' ? 'error' : toast.kind === 'success' ? 'success' : 'info',
            }, toast.text)
          : null,
        confirmUninstall
          ? h(dialog.UninstallEngineDialog, {
              onCancel: () => setConfirmUninstall(false),
              onConfirm: doUninstallEngine,
              busy: busy === 'uninstall-engine',
            })
          : null,
      )
    }

    return { DownloadProgress, InstallCard }
  },
})
