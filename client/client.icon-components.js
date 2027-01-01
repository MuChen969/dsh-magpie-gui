window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.icon-components.js',
  deps: ['./client.ui-constants.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const constants = require('./client.ui-constants.js')

    function MagpieLogo({ size = 24 } = {}) {
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'inline-block', flex: 'none', width: size, height: size,
          backgroundColor: 'currentColor',
          WebkitMaskImage: `url("${constants.MAGPIE_LOGO}")`, maskImage: `url("${constants.MAGPIE_LOGO}")`,
          WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center', maskPosition: 'center',
          WebkitMaskSize: 'contain', maskSize: 'contain',
        },
      })
    }


    function PowerGlyph({ size = 16 } = {}) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block', flex: 'none' },
      },
        h('path', { d: 'M8 2v6' }),
        h('path', { d: 'M12.27 4.4a6 6 0 1 1-8.51.03' }),
      )
    }
    function MagpieIcon({ size = 18 } = {}) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 36 36', fill: 'none',
        stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block' },
      },
        h('rect', { x: 4, y: 6, width: 28, height: 24, rx: 3 }),
        h('path', { d: 'M4 12 H32' }),
        h('circle', { cx: 8.5, cy: 9, r: 0.6, fill: 'currentColor', stroke: 'none' }),
        h('rect', { x: 8, y: 16, width: 8, height: 6, rx: 1.2 }),
        h('rect', { x: 20, y: 16, width: 8, height: 6, rx: 1.2 }),
        h('path', { d: 'M12 22 V26 M24 22 V26' }),
        h('circle', { cx: 12, cy: 27.5, r: 1, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 24, cy: 27.5, r: 1, fill: 'currentColor', stroke: 'none' }),
      )
    }
    function Spinner({ small }) {
      return h('span', {
        'aria-hidden': true,
        className: 'dsh-magpie-spinner' + (small ? ' dsh-magpie-spinner--sm' : ''),
        style: { verticalAlign: '-3px', marginRight: '6px' },
      })
    }
    function TrashIcon({ size = 13 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', flex: '0 0 auto', color: 'var(--dsw-alias-state-error-primary)' },
      },
        h('path', { d: 'M3 6h18' }),
        h('path', { d: 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2' }),
        h('path', { d: 'M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6' }),
        h('path', { d: 'M10 11v6M14 11v6' }),
      )
    }

    return { MagpieLogo, PowerGlyph, MagpieIcon, Spinner, TrashIcon }
  },
})
