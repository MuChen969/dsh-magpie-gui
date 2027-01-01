export const RELEASES_API = 'https://api.github.com/repos/yetone/magpie-releases/releases/latest'
export const RELEASES_TAG_API = 'https://api.github.com/repos/yetone/magpie-releases/releases/tags/'
export const OFFICIAL_RELEASES = 'https://github.com/yetone/magpie-releases/releases/download/'
export const SELF_PACKAGE_NAME = 'dsh-magpie-gui'
export const MAX_MIRROR_LENGTH = 2048
export const MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024
export const MAX_HTML_BYTES = 8 * 1024 * 1024
export const MAX_DOWNLOAD_REDIRECTS = 5
export const UPSTREAM_HEADERS_TIMEOUT_MS = 30000
export const OFFICIAL_TIMEOUT_MS = 20000
export const USER_AGENT = 'dsh-magpie'
export const GITHUB_API_HEADERS = { accept: 'application/vnd.github+json', 'user-agent': USER_AGENT }
export const SUMS_HEADERS = { accept: 'application/octet-stream', 'user-agent': USER_AGENT }
export const GITHUB_REDIRECT_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
])
export const UI_MOUNT = '/api/dsh-magpie/ui'
export const MAX_PROXY_BODY_BYTES = 1024 * 1024
export const DEFAULT_MIRROR = ''

export const ENGINE_ADDRESS_FILE = 'engine-address.json'
export const ENGINE_LOCK_FILE = 'engine.lock'
export const STALE_ENGINE_WAIT_MS = 6000

export const STRIPPED_UPSTREAM_HEADERS = new Set([
  'connection', 'transfer-encoding', 'content-length', 'location', 'set-cookie',
  'content-security-policy', 'x-frame-options',
])
export const FORWARDED_REQUEST_HEADERS = new Set([
  'accept', 'accept-language', 'cache-control', 'content-type', 'if-match',
  'if-modified-since', 'if-none-match', 'last-event-id', 'pragma', 'range',
  'user-agent', 'x-requested-with',
])

export const FOLDER_REVEAL_ROUTES = new Map([
  ['/api/datafolder/reveal', { viewPath: '/api/datafolder', wrapView: true }],
  ['/api/autobackup/reveal', { viewPath: '/api/autobackup' }],
  ['/api/davsync/reveal', { viewPath: '/api/davsync' }],
  ['/api/settings/reveal', {}],
  ['/api/settings/log/reveal', {}],
  ['/api/gateway/held/reveal', {}],
  ['/api/library/reveal', {}],
])
export const FOLDER_REVEAL_ERROR_PREFIX = "in the browser magpie can't open folders: it is "
