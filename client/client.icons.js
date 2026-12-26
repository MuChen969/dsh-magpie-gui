window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.icons.js',
  deps: ['./client.constants.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const constants = require('./client.constants.js')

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

    function GearGlyph({ size = 16 } = {}) {
      return h('svg', {
        width: size, height: size, viewBox: '.5 .5 15 15', fill: 'none',
        'aria-hidden': true, style: { display: 'block', flex: 'none' },
      },
        h('path', {
          d: 'M8 9.75012C8.9665 9.75012 9.75 8.96662 9.75 8.00012C9.75 7.03362 8.9665 6.25012 8 6.25012C7.0335 6.25012 6.25 7.03362 6.25 8.00012C6.25 8.96662 7.0335 9.75012 8 9.75012Z',
          stroke: 'currentColor',
        }),
        h('path', {
          d: 'M13.0107 7.79377C12.9505 7.89401 12.9205 7.94413 12.9205 7.99951C12.9205 8.0549 12.9505 8.10502 13.0106 8.20528L13.9849 9.83006C14.045 9.93029 14.0751 9.9804 14.0751 10.0358C14.0751 10.0911 14.045 10.1413 13.9849 10.2415L13.0037 11.8777C12.9468 11.9726 12.9184 12.0201 12.8725 12.0461C12.8267 12.072 12.7713 12.072 12.6607 12.072H10.6704C10.5598 12.072 10.5045 12.072 10.4586 12.098C10.4128 12.1239 10.3843 12.1714 10.3274 12.2662L9.33825 13.9142C9.28133 14.009 9.25287 14.0564 9.20703 14.0823C9.16118 14.1083 9.10588 14.1083 8.99529 14.1083H7.00486C6.89426 14.1083 6.83896 14.1083 6.79312 14.0823C6.74727 14.0564 6.71881 14.009 6.6619 13.9142L5.67273 12.2662C5.61581 12.1714 5.58735 12.1239 5.54151 12.098C5.49566 12.072 5.44036 12.072 5.32977 12.072H3.33945C3.2288 12.072 3.17347 12.072 3.12761 12.0461C3.08176 12.0201 3.0533 11.9726 2.9964 11.8777L2.0152 10.2415C1.9551 10.1413 1.92505 10.0911 1.92505 10.0358C1.92505 9.9804 1.9551 9.93029 2.0152 9.83006L2.98951 8.20528C3.04963 8.10502 3.07969 8.0549 3.07969 7.99951C3.07968 7.94413 3.04961 7.89401 2.98946 7.79377L2.01529 6.17011C1.95514 6.06987 1.92507 6.01975 1.92507 5.96437C1.92506 5.90899 1.95512 5.85886 2.01524 5.7586L2.9964 4.1224C3.0533 4.0275 3.08176 3.98005 3.12761 3.95408C3.17347 3.92811 3.2288 3.92811 3.33945 3.92811H5.32977C5.44036 3.92811 5.49566 3.92811 5.54151 3.90216C5.58735 3.87621 5.61581 3.82879 5.67273 3.73397L6.6619 2.08599C6.71881 1.99116 6.74727 1.94375 6.79312 1.9178C6.83896 1.89185 6.89426 1.89185 7.00486 1.89185H8.99529C9.10588 1.89185 9.16118 1.89185 9.20703 1.9178C9.25287 1.94375 9.28133 1.99116 9.33825 2.08599L10.3274 3.73397C10.3843 3.82879 10.4128 3.87621 10.4586 3.90216C10.5045 3.92811 10.5598 3.92811 10.6704 3.92811H12.6607C12.7713 3.92811 12.8267 3.92811 12.8725 3.95408C12.9184 3.98005 12.9468 4.0275 13.0037 4.1224L13.9849 5.7586C14.045 5.85886 14.0751 5.90899 14.0751 5.96437C14.0751 6.01975 14.045 6.06987 13.9849 6.17011L13.0107 7.79377Z',
          stroke: 'currentColor', 'stroke-miterlimit': 10,
        }),
      )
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
      const s = typeof size === 'number' && size > 0 ? size : 18
      return h('svg', {
        width: s, height: s, viewBox: '0 0 36 36', fill: 'none',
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

    return { MagpieLogo, GearGlyph, PowerGlyph, MagpieIcon, Spinner, TrashIcon }
  },
})
