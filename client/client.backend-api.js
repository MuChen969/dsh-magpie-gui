window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.backend-api.js',
  deps: ['./client.shared-state.js', './client.ui-constants.js'],
  factory(require) {
    const state = require('./client.shared-state.js')
    const constants = require('./client.ui-constants.js')

    function errText(err) {
      const code = err && typeof err === 'object' ? err.code : null
      const key = code && constants.SERVER_ERROR_KEYS[code]
      if (key) {
        const base = state.t(key)
        const detail = String(err?.message ?? '')
        return constants.DETAILED_ERROR_CODES.has(code) && detail && detail !== base ? `${base}: ${detail}` : base
      }
      return String(err?.message ?? err)
    }
    async function readApi(r) {
      const data = await r.json()
      if (data && data.ok === false && data.code && constants.SERVER_ERROR_KEYS[data.code]) {
        const err = new Error(data.error || state.t(constants.SERVER_ERROR_KEYS[data.code]))
        err.code = data.code
        throw err
      }
      return data
    }
    async function apiGet(path) {
      const r = await fetch(`${constants.API_BASE}${path}`, { headers: { accept: 'application/json' } })
      return readApi(r)
    }
    async function apiPost(path, body) {
      const r = await fetch(`${constants.API_BASE}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      return readApi(r)
    }

    return { errText, readApi, apiGet, apiPost }
  },
})
