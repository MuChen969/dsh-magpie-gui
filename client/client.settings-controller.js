window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.settings-controller.js',
  deps: ['./client.shared-state.js', './client.backend-api.js', './client.status-indicator.js'],
  factory(require) {
    const React = require('react')
    const state = require('./client.shared-state.js')
    const api = require('./client.backend-api.js')
    const status = require('./client.status-indicator.js')

    function useEngineSettingsController() {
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
          if (!silent) {
            setMirror(data.settings?.mirror || '')
            notify('info', state.t('card.refreshDone'))
          }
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
        const seq = ++refreshSeq.current
        api.apiGet('/install/status').then((data) => {
          if (!alive || seq !== refreshSeq.current) return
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
        try { await fn() } finally { setBusy('') }
      }

      async function onInstall() {
        await withAction('install', async () => {
          notify('info', state.t('card.installStarted'))
          try {
            const data = await api.apiPost('/install', {})
            if (!data.ok) throw new Error(data.error || state.t('error.installRequestFailed'))
            await refresh({ silent: true })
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

      async function doUninstallEngine() {
        await withAction('uninstall-engine', async () => {
          notify('info', state.t('card.uninstalling'))
          try {
            const data = await api.apiPost('/uninstall-engine', {})
            if (!data.ok) throw new Error(data.error || state.t('error.uninstallFailed'))
            await refresh({ silent: true })
            notify('success', state.t('card.uninstalled'))
          } catch (err) {
            notify('error', state.t('card.uninstallFailed', { error: api.errText(err) }))
          } finally {
            setConfirmUninstall(false)
          }
        })
      }

      return {
        info, mirror, setMirror, confirmUninstall, setConfirmUninstall, busy, toast,
        onInstall, onSave, onToggleEngine, doUninstallEngine,
        onUninstallEngine: () => setConfirmUninstall(true),
      }
    }

    return { useEngineSettingsController }
  },
})
