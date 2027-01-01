window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.status-indicator.js',
  deps: ['./client.shared-state.js', './client.backend-api.js', './client.icon-components.js', './client.style-definitions.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.shared-state.js')
    const api = require('./client.backend-api.js')
    const icons = require('./client.icon-components.js')
    const styles = require('./client.style-definitions.js')

    function publishStatus(info, failed = false) {
      state.statusState.transientUntil = 0
      state.statusState.snapshot = info
      state.statusState.failed = Boolean(failed)
      for (const fn of state.statusState.listeners) {
        try { fn(state.statusState.snapshot, state.statusState.failed) } catch { }
      }
    }

    function subscribeStatus(fn) {
      state.statusState.listeners.add(fn)
      fn(state.statusState.snapshot, state.statusState.failed)
      return () => { state.statusState.listeners.delete(fn) }
    }

    async function refreshStatus(isAlive = () => true, options = {}) {
      try {
        const info = await api.apiGet('/install/status')
        if (!isAlive()) return null
        if (options.preserveTransient && Date.now() < state.statusState.transientUntil) return info
        publishStatus(info, !info || info.ok === false)
        return info
      } catch {
        if (!isAlive()) return null
        publishStatus(null, true)
        return null
      }
    }

    function publishTransient(engineState) {
      const base = state.statusState.snapshot && typeof state.statusState.snapshot === 'object'
        ? state.statusState.snapshot
        : { ok: true, installed: true }
      publishStatus({ ...base, ok: true, engineState }, false)
      state.statusState.transientUntil = Date.now() + 15000
    }

    function sidebarStatus(info, failed) {
      if (!failed && info && info.ok !== false && !info.installed) return null
      const status = cardStatus(info, failed)
      return { tone: status.sidebarTone, label: state.t(status.labelKey), ...(status.pulse ? { pulse: true } : {}) }
    }

    function statusPollDelay(info, failed) {
      if (failed || !info || info.ok === false) return 3000
      if (info.install && info.install.installing) return 1200
      if (!info.installed) return 5000
      if (info.engineState !== 'ready') return 1500
      return 15000
    }

    const ENGINE_STATUS_TABLE = {
      ready: { sidebarTone: 'success', tagTone: 'success', labelKey: 'status.ready' },
      starting: { sidebarTone: 'business', tagTone: 'info', labelKey: 'status.starting' },
      stopped: { sidebarTone: 'dimmed', tagTone: 'neutral', labelKey: 'status.stopped' },
      error: { sidebarTone: 'error', tagTone: 'danger', labelKey: 'status.error' },
    }
    function cardStatus(info, failed) {
      if (failed || !info || info.ok === false) {
        return { sidebarTone: 'dimmed', tagTone: 'neutral', labelKey: 'status.failed' }
      }
      if (info.install && info.install.installing) {
        return { sidebarTone: 'business', tagTone: 'info', labelKey: 'status.installing', pulse: true }
      }
      return ENGINE_STATUS_TABLE[info.engineState] || ENGINE_STATUS_TABLE.error
    }
    function StatusAwareIcon(props) {
      const raw = props && props.size
      const size = typeof raw === 'number' && raw > 0 ? raw : 18
      const [status, setStatus] = React.useState(() => sidebarStatus(state.statusState.snapshot, state.statusState.failed))

      React.useEffect(() => {
        let alive = true
        let timer = null
        const unsubscribe = subscribeStatus((info, failed) => setStatus(sidebarStatus(info, failed)))
        function schedule(info, failed) {
          if (!alive) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => { void poll() }, statusPollDelay(info, failed))
        }
        async function poll() {
          const info = await refreshStatus(() => alive, { preserveTransient: true })
          if (!alive) return
          schedule(state.statusState.snapshot, state.statusState.failed)
        }
        function wake() {
          if (!alive || document.hidden) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => { void poll() }, 0)
        }
        void poll()
        document.addEventListener('visibilitychange', wake)
        window.addEventListener('focus', wake)
        return () => {
          alive = false
          if (timer) clearTimeout(timer)
          unsubscribe()
          document.removeEventListener('visibilitychange', wake)
          window.removeEventListener('focus', wake)
        }
      }, [])

      return h('span', {
        style: { position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, lineHeight: 0 },
      },
        h('style', {}, styles.SIDEBAR_STATUS_CSS),
        h(icons.MagpieIcon, { size }),
        status
          ? h('span', {
              className: 'dsh-magpie-side-dot' + (status.pulse ? ' dsh-magpie-side-dot--pulse' : ''),
              'data-tone': status.tone,
              role: 'img',
              'aria-label': status.label,
              title: status.label,
            })
          : null,
      )
    }

    return { publishStatus, subscribeStatus, refreshStatus, publishTransient, sidebarStatus, statusPollDelay, cardStatus, StatusAwareIcon }
  },
})
