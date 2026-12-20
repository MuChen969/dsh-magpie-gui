import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  let definition = null
  const sandbox = {
    window: {
      __ModuleLoader__: { load(def) { definition = def } },
      addEventListener() {},
      removeEventListener() {},
    },
    console,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(definition, 'client registers itself with the module loader')
  assert.equal(definition.id, 'dsh-magpie-gui')
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useRef: (v) => ({ current: v }),
  }
  const require = (name) => {
    if (name === 'react') return React
    throw new Error(`unexpected module ${name}`)
  }
  return definition.factory(require)
}

test('client registers the sidebar entry and both main panels', () => {
  const plugin = loadClient()
  assert.deepEqual([...plugin.inject], ['slots', 'locale', 'theme', 'layout'])
  const dictionaries = {}
  const registered = []
  const cleanups = []
  const ctx = {
    layout: { selectPanel() {} },
    locale: {
      register(ns, dicts) { dictionaries[ns] = dicts; return () => {} },
      bind(ns) { return (key) => `${ns}:${key}` },
    },
    theme: { getTheme: () => ({ active: { colorScheme: 'dark' } }) },
    get(name) {
      if (name === 'theme') return ctx.theme
      if (name === 'locale') return { getSnapshot: () => ({ active: 'zh-CN' }) }
      return undefined
    },
    on() { return () => {} },
    effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d) },
    slots: {
      inject(name, fn) { fn() },
      register(options, component) { registered.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)
  const dicts = dictionaries['dsh-magpie-gui']
  assert.ok(dicts, 'locale namespace registered')
  assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort(), 'zh/en dictionaries have the same keys')
  for (const key of ['error.invalidMirror', 'error.startFailed', 'card.mirrorSaveFailed', 'panel.title']) {
    assert.ok(key in dicts.zh, key)
    assert.ok(key in dicts.en, key)
  }
  const sidebar = registered.find((r) => r.options.name === 'sidebar.panellist')
  assert.equal(sidebar.options.id, 'magpie-workbench')
  assert.equal(typeof sidebar.component, 'function')
  const mains = registered.filter((r) => r.options.name === 'main').map((r) => r.options.key).sort()
  assert.deepEqual(mains, ['magpie-settings', 'magpie-workbench'])
})

test('client no longer ships dead components or the removed status helpers', () => {
  assert.ok(!source.includes('InstalledStatus'))
  assert.ok(!source.includes('function CheckIcon'))
  assert.ok(!source.includes('frameRef'))
  assert.ok(source.includes('ENGINE_STATUS_TABLE'))
  assert.ok(!source.includes('dangerouslySetInnerHTML'))
})
