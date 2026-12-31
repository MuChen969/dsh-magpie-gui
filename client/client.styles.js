window.__ModuleLoader__.load({
  id: 'dsh-magpie-gui',
  chunk: 'client.styles.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const SIDEBAR_STATUS_CSS = `
.dsh-magpie-side-dot{position:absolute;right:-2px;bottom:-2px;width:6px;height:6px;border-radius:50%;box-shadow:0 0 0 1.5px var(--dsw-alias-bg-base,var(--dsw-alias-bg-layer-1));pointer-events:none}
.dsh-magpie-side-dot[data-tone='success']{background:var(--dsw-alias-state-success-primary)}
.dsh-magpie-side-dot[data-tone='warn']{background:var(--dsw-alias-state-warn-primary)}
.dsh-magpie-side-dot[data-tone='error']{background:var(--dsw-alias-state-error-primary)}
.dsh-magpie-side-dot[data-tone='business']{background:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary))}
.dsh-magpie-side-dot[data-tone='dimmed']{background:var(--dsw-alias-label-dimmed)}
.dsh-magpie-side-dot--pulse{animation:dsh-magpie-side-dot-pulse 1.1s var(--ds-ease-in-out,ease) infinite alternate}
@keyframes dsh-magpie-side-dot-pulse{from{opacity:.45}to{opacity:1}}
`
    const MAGPIE_CSS = `

.dsh-magpie-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;border:none;border-radius:var(--dsw-radius-md,6px);cursor:pointer;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);background:transparent;padding:0 14px;transition:background .14s ease,border-color .14s ease}
.dsh-magpie-btn--md{height:36px}
.dsh-magpie-btn--sm{height:28px;font-size:12px;line-height:18px;padding:0 10px;border-radius:var(--dsw-radius-sm,5px)}
.dsh-magpie-btn--primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-label-on-color,var(--dsw-alias-bg-base)))}
@media(hover:hover){.dsh-magpie-btn--primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary))}}
.dsh-magpie-btn--outline{border:.5px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));background:transparent}
@media(hover:hover){.dsh-magpie-btn--outline:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}}
.dsh-magpie-btn--ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}
.dsh-magpie-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-bg-layer-2))}
.dsh-magpie-btn:disabled{cursor:not-allowed;opacity:.4}
.dsh-magpie-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}

.dsh-magpie-btn--danger{border:.5px solid var(--dsw-alias-state-error-primary);background:transparent;color:var(--dsw-alias-state-error-primary)}
@media(hover:hover){.dsh-magpie-btn--danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}}
.dsh-magpie-btn--danger.dsh-magpie-btn--solid{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-label-on-color,var(--dsw-alias-bg-base)))}
@media(hover:hover){.dsh-magpie-btn--danger.dsh-magpie-btn--solid:hover:not(:disabled){filter:brightness(1.08)}}





.dsh-magpie-tag{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:11px;line-height:17px;font-weight:500;white-space:nowrap}
.dsh-magpie-tag[data-tone='neutral']{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.dsh-magpie-tag[data-tone='outline']{border:.5px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary)}
.dsh-magpie-tag[data-tone='success']{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary)}
.dsh-magpie-tag[data-tone='warning']{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);color:var(--dsw-alias-state-warn-primary)}




.dsh-magpie-notice{display:flex;align-items:flex-start;gap:8px;padding:9px 12px;border-radius:var(--dsw-radius-md,6px);font-size:12px;line-height:1.6}
.dsh-magpie-notice[data-tone='error']{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,var(--dsw-alias-bg-layer-1));border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 26%,transparent);color:var(--dsw-alias-state-error-primary)}
.dsh-magpie-notice[data-tone='warning']{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,var(--dsw-alias-bg-layer-1));border:.5px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 26%,transparent);color:var(--dsw-alias-state-warn-primary)}
.dsh-magpie-notice[data-tone='info']{background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}

.dsh-magpie-notice.dsh-magpie-notice--banner{border-radius:0;border-width:0 0 .5px}


.dsh-magpie-workbench{display:flex;flex-direction:column;height:100%;width:100%;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);animation:dsh-magpie-panel-in .2s cubic-bezier(.22,.61,.36,1) both}

@keyframes dsh-magpie-panel-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.dsh-magpie-workbench{animation:none}}

.dsh-magpie-toolbar{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;min-height:36px;padding:4px 10px;border-bottom:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}

.dsh-magpie-view{flex:1;min-height:0;overflow-y:auto;padding:16px 20px;background:var(--dsw-alias-bg-base)}
.dsh-magpie-section{display:flex;flex-direction:column;gap:14px;color:var(--dsw-alias-label-primary)}
.dsh-magpie-section__title{font-size:14px;font-weight:500;line-height:20px;color:var(--dsw-alias-label-primary)}
.dsh-magpie-section__desc{font-size:13px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-magpie-center{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:var(--dsw-alias-label-secondary)}
.dsh-magpie-list{margin:6px 0 0;padding-left:18px;color:var(--dsw-alias-label-secondary)}



.nset-page{--nset-inset:clamp(24px,4vw,48px);box-sizing:border-box;display:flex;flex-direction:column;align-items:center;width:100%;height:100%;padding:0 var(--nset-inset) 48px;overflow-y:auto;color:var(--dsw-alias-label-primary)}
.nset-page>*{flex:none;width:100%;max-width:960px}

.nset-section{display:flex;flex-direction:column;gap:28px;width:100%;min-width:0;padding:8px 0}
.nset-section+.nset-section{margin-top:32px}
.nset-title{margin:0 0 -4px;font-size:18px;line-height:28px;font-weight:500;color:var(--dsw-alias-label-primary)}
.nset-group{display:flex;flex-direction:column;gap:10px;min-width:0}
.nset-group-title{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}

.nset-card{min-width:0;padding:0 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2))}
.nset-row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0}
.nset-row+.nset-row{border-top:.5px solid var(--dsw-alias-border-l2)}
.nset-row--stack{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:12px}
.nset-row-text{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}
.nset-row-title{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary)}
.nset-row-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}

.nset-head{display:flex;align-items:center;gap:8px}
.nset-label{flex:1;min-width:0;font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}
.nset-input{box-sizing:border-box;width:100%;height:34px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-layer-3);font:inherit;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary);outline:none}
.nset-input::placeholder{color:var(--dsw-alias-label-tertiary)}
.nset-input:focus-visible{border-color:var(--dsw-alias-state-business-primary)}
.nset-input:disabled{color:var(--dsw-alias-label-tertiary)}
.nset-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
@media(pointer:coarse){.nset-input{font-size:16px}}
@media(max-width:767px){.nset-page{--nset-inset:20px}}


.nstat{display:flex;flex-direction:column;gap:16px}
.nstat-main{display:flex;align-items:center;gap:14px}
.nstat-icon{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
.nstat-icon[data-active='true']{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-state-success-primary)}
.nstat-text{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0}
.nstat-name{font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}
.nstat-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nstat-meta{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}
.nstat-code{padding:1px 7px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px}
.nstat-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:1px;border-radius:var(--dsw-radius-md,12px);overflow:hidden;background:var(--dsw-alias-border-l2)}
.nstat-cell{display:flex;flex-direction:column;gap:3px;padding:10px 12px;background:var(--dsw-alias-bg-layer-3);min-width:0}
.nstat-cell-k{font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary)}
.nstat-cell-v{font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nstat-cell-v--mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}


.dsh-magpie-spinner{display:inline-block;position:relative;flex:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--dsw-alias-border-l2);animation:dsh-magpie-spin .8s linear infinite}
.dsh-magpie-spinner::after{content:"";position:absolute;inset:-2px;border-radius:50%;background:conic-gradient(var(--dsw-alias-brand-primary) 72deg,transparent 0);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 0)}
.dsh-magpie-spinner--sm{width:14px;height:14px;border-width:1.5px}
@keyframes dsh-magpie-spin{to{transform:rotate(360deg)}}


.dsh-magpie-progress{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l2)}
.dsh-magpie-progress__meta{display:flex;justify-content:space-between;gap:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-magpie-progress__track{height:6px;border-radius:999px;overflow:hidden;background:var(--dsw-alias-bg-layer-2)}
.dsh-magpie-progress__fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .25s ease}
.dsh-magpie-progress__fill--indeterminate{width:35%;animation:dsh-magpie-indeterminate 1.2s ease-in-out infinite}
@keyframes dsh-magpie-indeterminate{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}


.dsh-magpie-modal-root{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px}
.dsh-magpie-modal-mask{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.46));backdrop-filter:var(--dsw-mask-blur,blur(2px));animation:dsh-magpie-modal-in var(--ds-transition-duration,.16s) var(--ds-ease-in-out,ease)}
.dsh-magpie-modal{box-sizing:border-box;position:relative;z-index:1;display:flex;flex-direction:column;width:100%;max-width:420px;border-radius:var(--dsw-radius-panel,14px);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-2));box-shadow:var(--dsw-elevation-prominent,0 18px 48px rgba(0,0,0,.26));animation:dsh-magpie-modal-in var(--ds-transition-duration,.16s) var(--ds-ease-in-out,ease);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px}
.dsh-magpie-modal:focus{outline:none}

.dsh-magpie-modal__content{display:flex;flex-direction:column;gap:12px;padding:22px 24px 0}
.dsh-magpie-modal__header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dsh-magpie-modal__title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsh-magpie-modal__close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin:-2px -4px 0 0;border:none;border-radius:var(--dsw-radius-sm,5px);background:transparent;cursor:pointer;color:var(--dsw-alias-label-secondary)}
@media(hover:hover){.dsh-magpie-modal__close:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2))}}
.dsh-magpie-modal__desc{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-magpie-modal__footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:28px 24px 24px}

.dsh-magpie-modal__confirm{--dsw-alias-button-primary-fill:var(--dsw-alias-state-error-primary);--dsw-alias-button-primary-hover:var(--dsw-alias-state-error-primary)}
@keyframes dsh-magpie-modal-in{0%{opacity:0}100%{opacity:1}}


.dsh-magpie-toast{position:fixed;top:40px;left:50%;z-index:1100;pointer-events:none;display:flex;align-items:center;gap:10px;width:max-content;max-width:min(640px,calc(100vw - 48px));padding:12px 16px;border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-toast-bg,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-toast-label,var(--dsw-alias-label-primary));box-shadow:var(--dsw-shadow-lv3,0 8px 24px rgba(0,0,0,.18));font-size:14px;line-height:22px;transform:translateX(-50%);animation:dsh-magpie-toast-in .16s ease-out}
.dsh-magpie-toast[data-kind='error']{color:var(--dsw-alias-state-error-primary)}
.dsh-magpie-toast[data-kind='success']{color:var(--dsw-alias-state-success-primary)}
@keyframes dsh-magpie-toast-in{0%{opacity:0;transform:translate(-50%,-6px)}100%{opacity:1;transform:translate(-50%,0)}}

.dsh-magpie-progress--engine{width:min(440px,86vw);text-align:left}
.dsh-magpie-progress__title{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsh-magpie-progress__age{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-magpie-progress__age[data-tone='warn']{color:var(--dsw-alias-state-warn-primary)}
.dsh-magpie-progress__retry{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}

@media(prefers-reduced-motion:reduce){
  .dsh-magpie-modal-mask,.dsh-magpie-modal,.dsh-magpie-toast{animation:none}
  .dsh-magpie-spinner,.dsh-magpie-progress__fill--indeterminate{animation:none}
}
`

    function btnClass(...parts) {
      return ['dsh-magpie-btn', ...parts.filter(Boolean).map((p) => 'dsh-magpie-btn--' + p)].join(' ')
    }
    function Styles() {
      return h('style', {}, MAGPIE_CSS)
    }

    return { SIDEBAR_STATUS_CSS, MAGPIE_CSS, btnClass, Styles }
  },
})
