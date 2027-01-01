window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.bundle-settings-page.js',
  deps: ['./client.shared-state.js', './client.settings-card.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.shared-state.js')
    const installCard = require('./client.settings-card.js')

    function BundleConfigView(props) {
      if (props?.view === 'summary') return h('span', {}, state.t('card.summary'))
      return h(installCard.InstallCard, { embedded: true })
    }

    return { BundleConfigView }
  },
})
