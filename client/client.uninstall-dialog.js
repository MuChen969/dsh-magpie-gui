window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.uninstall-dialog.js',
  deps: ['./client.shared-state.js', './client.style-definitions.js', './client.icon-components.js'],
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const state = require('./client.shared-state.js')
    const styles = require('./client.style-definitions.js')
    const icons = require('./client.icon-components.js')

    function UninstallEngineDialog({ onCancel, onConfirm, busy }) {
      const cancelRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const onCancelRef = React.useRef(onCancel)
      onCancelRef.current = onCancel

      React.useEffect(() => {
        const previouslyFocused = document.activeElement
        cancelRef.current?.focus()
        return () => { try { previouslyFocused?.focus?.() } catch { } }
      }, [])

      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape' && !busy) { event.preventDefault(); onCancelRef.current(); return }
          if (event.key === 'Tab') {
            const items = panelRef.current?.querySelectorAll('button:not(:disabled)')
            if (!items || items.length === 0) { event.preventDefault(); panelRef.current?.focus(); return }
            const first = items[0]
            const last = items[items.length - 1]
            const active = document.activeElement
            if (event.shiftKey && (active === first || !panelRef.current?.contains(active))) {
              event.preventDefault(); last.focus()
            } else if (!event.shiftKey && (active === last || !panelRef.current?.contains(active))) {
              event.preventDefault(); first.focus()
            }
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [busy])

      return h('div', {
        className: 'dsh-magpie-modal-root',
        onClick: (event) => { if (event.target === event.currentTarget && !busy) onCancel() },
      },
        h('div', { className: 'dsh-magpie-modal-mask', 'aria-hidden': true, onClick: (event) => { if (!busy) onCancel() } }),
        h('div', {
          ref: panelRef,
          className: 'dsh-magpie-modal',
          role: 'dialog', 'aria-modal': 'true',
          'aria-labelledby': 'dsh-magpie-uninstall-engine-title',
          'aria-describedby': 'dsh-magpie-uninstall-engine-desc',
          tabIndex: -1,
          onClick: (event) => event.stopPropagation(),
        },
          h('div', { className: 'dsh-magpie-modal__content' },
            h('div', { className: 'dsh-magpie-modal__header' },
              h('h2', { id: 'dsh-magpie-uninstall-engine-title', className: 'dsh-magpie-modal__title' }, state.t('dialog.title')),
              h('button', {
                type: 'button', className: 'dsh-magpie-modal__close', 'aria-label': state.t('dialog.close'),
                disabled: busy, onClick: onCancel,
              },
                h('svg', {
                  width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
                  stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
                  'aria-hidden': true, style: { display: 'block' },
                },
                  h('path', { d: 'M6 6l12 12M18 6 6 18' }),
                ),
              ),
            ),
            h('p', { id: 'dsh-magpie-uninstall-engine-desc', className: 'dsh-magpie-modal__desc' },
              state.t('dialog.desc')),
          ),
          h('div', { className: 'dsh-magpie-modal__footer' },
            h('button', {
              ref: cancelRef, className: styles.btnClass('outline', 'md'),
              disabled: busy, onClick: onCancel,
            }, state.t('dialog.cancel')),
            h('button', {
              className: styles.btnClass('primary', 'md') + ' dsh-magpie-modal__confirm',
              disabled: busy, onClick: onConfirm,
            }, busy ? h('span', {}, h(icons.Spinner, { small: true }), state.t('dialog.busy')) : state.t('dialog.confirm')),
          )
        )
      )
    }

    return { UninstallEngineDialog }
  },
})
