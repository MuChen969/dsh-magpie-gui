import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validateMirror, normalizeMirror, isPrivateAddress, isLoopbackAddress,
  parseSha256Sums, rewriteUpstreamHtmlPaths, proxiedCsp, UI_MOUNT, DEFAULT_MIRROR,
} from '../magpie-engine.js'

test('validateMirror accepts https domain prefixes and canonicalizes them', () => {
  assert.deepEqual(validateMirror('https://gh-proxy.com'), { ok: true, value: 'https://gh-proxy.com/' })
  assert.deepEqual(validateMirror('https://example.com/prefix'), { ok: true, value: 'https://example.com/prefix/' })
  assert.deepEqual(validateMirror('mirror.example.com'), { ok: true, value: 'https://mirror.example.com/' })
  assert.deepEqual(validateMirror('  https://example.com:8443/a/b/  '), { ok: true, value: 'https://example.com:8443/a/b/' })
})

test('validateMirror treats empty as "use official GitHub"', () => {
  assert.deepEqual(validateMirror(''), { ok: true, value: '' })
  assert.deepEqual(validateMirror('   '), { ok: true, value: '' })
  assert.deepEqual(validateMirror(null), { ok: true, value: '' })
  assert.deepEqual(validateMirror(undefined), { ok: true, value: '' })
})

test('validateMirror rejects non-https, IP literals, credentials and local names', () => {
  const bad = [
    'http://example.com/', 'ftp://example.com/', 'https://127.0.0.1/', 'https://[::1]/',
    'https://localhost/', 'https://LOCALHOST./', 'https://foo.localhost/', 'https://foo.local/',
    'https://foo.internal/', 'https://user:pass@example.com/', 'https://2130706433/',
    'https://0x7f000001/', 'https://[::ffff:127.0.0.1]/', 'not a url', 'https://intranet/',
    123, {}, 'https://' + 'a'.repeat(3000) + '.com/',
  ]
  for (const input of bad) {
    const result = validateMirror(input)
    assert.equal(result.ok, false, `expected rejection for ${String(input)}`)
    assert.equal(typeof result.error, 'string')
    assert.ok(result.error.length > 0)
  }
})

test('normalizeMirror falls back to the official URL for invalid input', () => {
  assert.equal(normalizeMirror('https://example.com/x'), 'https://example.com/x/')
  assert.equal(normalizeMirror('http://example.com/'), '')
  assert.equal(normalizeMirror('https://127.0.0.1/'), '')
  assert.equal(normalizeMirror(undefined), DEFAULT_MIRROR)
})

test('isPrivateAddress rejects non-public IPv4 ranges', () => {
  const privateOnes = [
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '127.255.255.254', '169.254.169.254',
    '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1',
    '198.18.0.1', '198.19.255.255', '198.51.100.1', '203.0.113.1', '224.0.0.1', '239.1.2.3',
    '240.0.0.1', '255.255.255.255', 'garbage', '999.1.1.1', '', '1.2.3',
  ]
  for (const address of privateOnes) assert.equal(isPrivateAddress(address), true, address)
  for (const address of ['1.1.1.1', '8.8.8.8', '172.15.0.1', '172.32.0.1', '100.63.255.255', '100.128.0.1', '192.169.1.1', '203.0.114.1']) {
    assert.equal(isPrivateAddress(address), false, address)
  }
})

test('isPrivateAddress rejects special IPv6 forms and their embedded IPv4 addresses', () => {
  const privateOnes = [
    '::', '::1', '0:0:0:0:0:0:0:1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fec0::1', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:a00:1', '::ffff:192.168.1.1',
    '::ffff:169.254.169.254', '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a00:1', '::ffff:0:127.0.0.1',
    '2002:7f00:1::', '2002:a00:1::', '2001::1', '2001:db8::1', '100::1', 'not-an-address',
    '2001:20::1', '2001:2::1',
  ]
  for (const address of privateOnes) assert.equal(isPrivateAddress(address), true, address)
  for (const address of ['2606:4700:4700::1111', '2400:cb00::1', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::']) {
    assert.equal(isPrivateAddress(address), false, address)
  }
})

test('isLoopbackAddress recognizes loopback peers only', () => {
  for (const address of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
    assert.equal(isLoopbackAddress(address), true, address)
  }
  for (const address of ['', '10.0.0.1', '192.168.1.1', '::ffff:10.0.0.1', 'fe80::1', '2001:db8::1', '128.0.0.1']) {
    assert.equal(isLoopbackAddress(address), false, address)
  }
})

test('parseSha256Sums matches exact file names only', () => {
  const hashA = 'a'.repeat(64)
  const hashB = 'b'.repeat(64)
  const text = `${hashA}  magpie-windows-amd64.exe\n${hashB} *magpie-darwin-arm64\n`
  assert.equal(parseSha256Sums(text, 'magpie-darwin-arm64'), hashB)
  assert.equal(parseSha256Sums(`${hashB.toUpperCase()}  magpie-darwin-arm64\n`, 'magpie-darwin-arm64'), hashB)
  assert.equal(parseSha256Sums(`${hashA}  ./magpie-windows-amd64.exe\n`, 'magpie-windows-amd64.exe'), null)
  assert.equal(parseSha256Sums(text, 'magpie-darwin-arm64.exe'), null)
  assert.equal(parseSha256Sums('not a sums file', 'magpie-darwin-arm64'), null)
  assert.equal(parseSha256Sums(null, 'x'), null)
})

test('rewriteUpstreamHtmlPaths rewrites root-relative resources only', () => {
  const html = [
    '<script src="/app.js"></script>',
    "<a href='/docs'>docs</a>",
    '<img srcset="/a.png 1x, /b.png 2x">',
    '<img src=/c.png>',
    '<div style="background:url(/d.png)"></div>',
    '<a href="//cdn.example.com/x">cdn</a>',
    '<a href="https://example.com/y">ext</a>',
    '<a href="#frag">frag</a>',
    '<img data-src="/lazy.png" data-href="/lazy-route">',
  ].join('')
  const out = rewriteUpstreamHtmlPaths(html, UI_MOUNT)
  assert.ok(out.includes(`src="${UI_MOUNT}/app.js"`))
  assert.ok(out.includes(`href='${UI_MOUNT}/docs'`))
  assert.ok(out.includes(`srcset="${UI_MOUNT}/a.png 1x, ${UI_MOUNT}/b.png 2x"`))
  assert.ok(out.includes(`src=${UI_MOUNT}/c.png`))
  assert.ok(out.includes(`url(${UI_MOUNT}/d.png)`))
  assert.ok(out.includes('href="//cdn.example.com/x"'))
  assert.ok(out.includes('href="https://example.com/y"'))
  assert.ok(out.includes('href="#frag"'))
  assert.ok(out.includes('data-src="/lazy.png"'))
  assert.ok(out.includes('data-href="/lazy-route"'))
})

test('proxiedCsp blocks plugins/objects and external plain http', () => {
  const csp = proxiedCsp()
  assert.ok(csp.includes("object-src 'none'"))
  assert.ok(csp.includes("base-uri 'self'"))
  assert.ok(!/http:\/\/(?!127\.0\.0\.1|localhost|\[::1\])/.test(csp))
})
