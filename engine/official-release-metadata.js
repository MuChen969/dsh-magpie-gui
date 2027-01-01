import { OFFICIAL_RELEASES, OFFICIAL_TIMEOUT_MS, RELEASES_TAG_API, GITHUB_API_HEADERS, SUMS_HEADERS } from './engine-constants.js'
import { engineError } from './shared-utilities.js'

function officialSignal(signal) {
  const timeout = AbortSignal.timeout(OFFICIAL_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export async function fetchOfficialJson(url, signal) {
  const res = await fetch(url, { headers: GITHUB_API_HEADERS, signal: officialSignal(signal) })
  if (!res.ok) throw engineError(`HTTP ${res.status}`)
  return res.json()
}

export async function fetchOfficialSums(assetUrl, tag, signal) {
  let apiError = assetUrl ? null : engineError('no SHA256SUMS asset in release')
  if (assetUrl) {
    try {
      const sumsRes = await fetch(assetUrl, { headers: SUMS_HEADERS, signal: officialSignal(signal) })
      if (!sumsRes.ok) throw engineError(`HTTP ${sumsRes.status}`)
      return await sumsRes.text()
    } catch (error) {
      if (signal?.aborted) throw error
      apiError = error
    }
  }
  try {
    const sumsRes = await fetch(`${OFFICIAL_RELEASES}${encodeURIComponent(tag)}/SHA256SUMS`, { signal: officialSignal(signal) })
    if (!sumsRes.ok) throw engineError(`HTTP ${sumsRes.status}`)
    return await sumsRes.text()
  } catch (fallbackError) {
    if (signal?.aborted) throw fallbackError
    throw engineError(`official SHA256SUMS unavailable via API (${String(apiError?.message ?? apiError)}) and github.com (${String(fallbackError?.message ?? fallbackError)})`)
  }
}

export async function lookupOfficialSumsForTag(tag, signal) {
  const candidates = [...new Set([tag, tag.replace(/^v/i, '')])]
  let lastError = null
  const attempt = async (fn) => {
    try { return { value: await fn() } }
    catch (error) { if (signal?.aborted) throw error; lastError = error; return null }
  }
  for (const candidate of candidates) {
    const releaseResult = await attempt(() => fetchOfficialJson(`${RELEASES_TAG_API}${encodeURIComponent(candidate)}`, signal))
    const release = releaseResult?.value
    const assetUrl = release && release.tag_name === candidate
      ? ((release.assets ?? []).find((item) => item.name === 'SHA256SUMS')?.url ?? null)
      : null
    const sumsResult = await attempt(() => fetchOfficialSums(assetUrl, candidate, signal))
    if (sumsResult) return sumsResult.value
  }
  throw lastError ?? engineError(`official SHA256SUMS for ${tag} unavailable`)
}
