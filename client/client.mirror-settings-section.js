window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.mirror-settings-section.js',
  deps: ['./client.shared-state.js', './client.style-definitions.js'],
  factory(require) {
    const h = require('react').createElement
    const state = require('./client.shared-state.js')
    const styles = require('./client.style-definitions.js')

    function MirrorSection({ info, mirror, busy, statusTag, onEdit, onSave, dim, buttonContent }) {
      return h('div', { className: 'nset-section' },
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
                onChange: (e) => onEdit(e.target.value),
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
              }, buttonContent('save', state.t('card.save'))),
            ),
          ),
        ),
      )
    }

    return { MirrorSection }
  },
})
