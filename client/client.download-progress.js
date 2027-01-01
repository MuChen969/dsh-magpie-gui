window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.download-progress.js',
  deps: ['./client.shared-state.js'],
  factory(require) {
    const state = require('./client.shared-state.js')
    const h = require('react').createElement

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

    return { DownloadProgress }
  },
})
