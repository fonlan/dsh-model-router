// @ts-nocheck
// Migrated from the locally shipped v0.4.1 build (lib/admin-api.js) so the source
// tree can reproduce that build. The module was authored in plain ESM and
// is retained as JavaScript-compatible TypeScript; tighten its host types
// incrementally when the surrounding DSH APIs stabilise.
/**
 * Administrative HTTP API for the model-router conversation view.
 *
 * The view lives in the conversation header next to Chat / Trajectory / Stats
 * and calls these routes under `/plugins/@fonlan/dsh-model-router/api/...`.
 * Providers and models are edited in the mounted pi-ai entry through
 * `ctx.configEditor`; keys go through the credentials seam; per-model
 * temperature goes through the router service so the running `agent/request`
 * listener sees it immediately.
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'

const API_PREFIX = '/plugins/@fonlan/dsh-model-router/api'
const PI_AI = '@deepseek-ai/dsh-llm-pi-ai'
const API_KINDS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']

function header(headers, name) {
  const value = headers[name]
  return typeof value === 'string' ? value : undefined
}

function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4 && parts[0] === '127' && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255)
}

function isTrustedApiRequest(req, trustedHosts) {
  const host = header(req.headers, 'host')
  if (host === undefined) return false
  let hostUrl
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (!isLoopbackHostname(hostUrl.hostname) && !trustedHosts.includes(hostUrl.host) && !trustedHosts.includes(hostUrl.hostname)) return false
  if (header(req.headers, 'sec-fetch-site') === 'cross-site') return false
  const origin = header(req.headers, 'origin')
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

function trustedHostsOf(ctx) {
  for (const entry of ctx.get('loader')?.entries?.() ?? []) {
    if (entry.options?.name === 'connection') return entry.options.config?.trustedHosts ?? []
  }
  return []
}

function writeJson(res, body) {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function writeError(res, code, message, status = 400) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ ok: false, error: { code, message } }))
}

async function readJsonBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  try {
    const parsed = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function str(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} 不能为空`)
  return value.trim()
}

function positiveInt(value, field) {
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${field} 必须是正整数`)
  return n
}

function piEntry(ctx) {
  const editor = ctx.get('configEditor')
  if (editor === undefined) throw new Error('configEditor 服务不可用')
  const entry = editor.entries().find(candidate => candidate.options.name === PI_AI)
  if (entry === undefined) throw new Error(`provider entry ${PI_AI} is not mounted`)
  return { editor, entry }
}

function providerMap(entry) {
  return { ...(entry.options.config?.providers ?? {}) }
}

async function mutateProviders(ctx, mutate) {
  const { editor, entry } = piEntry(ctx)
  let result
  await editor.edit(entry, (current, inherited) => {
    const next = { ...current }
    const providers = { ...((current.providers ?? inherited.providers) ?? {}) }
    result = mutate(providers)
    next.providers = providers
    return next
  })
  return result
}

function credentialRefFor(providerId, provider) {
  const declared = typeof provider?.apiKeyEnv === 'string' ? provider.apiKeyEnv.trim() : ''
  if (declared !== '') return declared
  const stem = providerId.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
  return `${/^[0-9]/.test(stem) ? 'MODEL_' : ''}${stem}_API_KEY`
}

/** Stable per-model prompt-cache key for the pi-ai sessionId path. */
function autoCacheKey(providerId, modelId) {
  const raw = `${providerId}-${modelId}`.toLowerCase()
  const key = raw.replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return key.slice(0, 64) || `model-${String(modelId).slice(-8)}`
}

// On the Gemini Responses route, pi-ai owns session affinity. Do not
// generate or store a model-wide key, even for older panel clients.
function usesSessionCache(id, provider) {
  return id === 'gemini' && provider.api === 'openai-responses'
}

const reasoningCache = new Map()
const REASONING_CACHE_TTL = 60_000

function reasoningTimeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('reasoning lookup timeout')), ms))
}

async function resolveReasoning(llm, provider, model) {
  if (llm === undefined) return null
  const key = `${provider}/${model}`
  const cached = reasoningCache.get(key)
  if (cached !== undefined && Date.now() - cached.at < REASONING_CACHE_TTL) return cached.value
  try {
    const info = await Promise.race([
      llm.resolveModelInfo(provider, model),
      reasoningTimeout(1500),
    ])
    const value = info?.reasoning ?? null
    reasoningCache.set(key, { value, at: Date.now() })
    return value
  } catch {
    reasoningCache.set(key, { value: null, at: Date.now() })
    return null
  }
}

async function adminStatus(ctx, service) {
  const { entry } = piEntry(ctx)
  const providers = providerMap(entry)
  const credentials = ctx.get('credentials')
  const temperatures = service.config().temperatures ?? {}
  const cacheKeys = service.config().cacheKeys ?? {}
  const configuredReasoning = service.config().reasoningEfforts ?? {}
  const llm = ctx.get('llm')
  const rows = []
  for (const [id, provider] of Object.entries(providers)) {
    const sessionCache = usesSessionCache(id, provider)
    let keyConfigured = null
    if (credentials !== undefined) {
      try {
        keyConfigured = (await credentials.describe(credentialRef(credentialRefFor(id, provider)))).configured
      } catch {
        // ignore a malformed reference
      }
    }
    const providerModels = Array.isArray(provider.models) ? provider.models : []
    const resolved = await Promise.all(providerModels.map(model => resolveReasoning(llm, id, model.id)))
    const models = providerModels.map((model, index) => {
      const reasoning = resolved[index]
      const actualEfforts = Array.isArray(reasoning?.efforts) ? reasoning.efforts : []
      const configEfforts = model.reasoningEfforts !== undefined
        && model.reasoningEfforts !== null
        && typeof model.reasoningEfforts === 'object'
        && !Array.isArray(model.reasoningEfforts) && model.reasoningEfforts !== false
        ? Object.keys(model.reasoningEfforts)
        : []
      const efforts = actualEfforts.length > 0
        ? actualEfforts.map(effort => ({ id: effort.id, name: effort.name ?? effort.id, description: effort.description ?? null }))
        : configEfforts.map(effort => ({ id: effort, name: effort, description: null }))
      return {
        id: model.id,
        name: model.name ?? model.id,
        contextWindow: model.contextWindow ?? null,
        maxTokens: model.maxTokens ?? null,
        temperature: temperatures[model.id] ?? null,
        prefixCache: model.compat?.supportsLongCacheRetention === true,
        cacheKey: sessionCache ? '' : (cacheKeys[model.id] ?? ''),
        ...(sessionCache ? { sessionCache: true } : {}),
        cacheRetention: provider.cacheRetention ?? null,
        nativeCache: provider.api === 'anthropic-messages',
        reasoningEffort: configuredReasoning[model.id] ?? '',
        reasoningEfforts: efforts,
        defaultReasoningEffort: reasoning?.defaultEffort ?? null,
      }
    })
    rows.push({
      id,
      displayName: provider.displayName ?? id,
      api: provider.api ?? null,
      baseURL: provider.baseURL ?? null,
      apiKeyEnv: provider.apiKeyEnv ?? null,
      keyConfigured,
      models,
    })
  }
  const defaultModel = ctx.get('agentDefaultModel')?.currentSelection() ?? null
  return { defaultModel, temperatures, cacheKeys, providers: rows }
}

export function registerAdminApiRoutes(ctx, service) {
  const fence = req => isTrustedApiRequest(req, trustedHostsOf(ctx))
  const disposers = []
  const route = (name, handler) => {
    disposers.push(ctx.webServer.register({
      auth: 'anonymous',
      kind: 'prefix',
      path: `${API_PREFIX}/${name}`,
      handler: async (req, res) => {
        if (!fence(req)) {
          writeError(res, 'forbidden', 'forbidden', 403)
          return
        }
        if (req.method !== 'POST' && req.method !== 'GET') {
          writeError(res, 'method', 'method not allowed', 405)
          return
        }
        const payload = await readJsonBody(req)
        try {
          writeJson(res, { ok: true, value: await handler(payload) })
        } catch (error) {
          writeError(res, 'error', error instanceof Error ? error.message : String(error))
        }
      },
    }))
  }

  route('admin-status', async () => adminStatus(ctx, service))

  route('admin-save-model', async (p) => {
    const providerId = str(p.provider, 'provider')
    const modelId = str(p.model, 'model')
    const requestedRetention = p.cacheRetention === 'short' || p.cacheRetention === 'long' || p.cacheRetention === 'none'
      ? p.cacheRetention
      : undefined
    const requestedReasoning = typeof p.reasoningEffort === 'string' ? p.reasoningEffort.trim() : undefined
    const temperature = p.temperature == null ? undefined : Number(p.temperature)
    if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
      throw new Error('temperature 必须是 0–2 的数字')
    }
    let nativeProvider = false
    let sessionCache = false
    await mutateProviders(ctx, (providers) => {
      const provider = providers[providerId]
      if (provider === undefined) throw new Error(`provider "${providerId}" does not exist`)
      nativeProvider = provider.api === 'anthropic-messages'
      sessionCache = usesSessionCache(providerId, provider)
      const models = Array.isArray(provider.models) ? [...provider.models] : []
      const at = models.findIndex(candidate => candidate.id === modelId)
      if (at < 0) throw new Error(`model "${modelId}" does not exist on "${providerId}"`)
      const next = { ...models[at] }
      if (p.contextWindow === null) delete next.contextWindow
      else if (p.contextWindow !== undefined) next.contextWindow = positiveInt(p.contextWindow, 'contextWindow')
      if (p.maxTokens === null) delete next.maxTokens
      else if (p.maxTokens !== undefined) next.maxTokens = positiveInt(p.maxTokens, 'maxTokens')
      // 前缀缓存：模型 compat 开关 + provider 的 cacheRetention 长缓存
      if (p.prefixCache !== undefined) {
        const compat = { ...(next.compat ?? {}) }
        if (p.prefixCache) compat.supportsLongCacheRetention = true
        else delete compat.supportsLongCacheRetention
        if (Object.keys(compat).length > 0) next.compat = compat
        else delete next.compat
      }
      models[at] = next
      const nextProvider = { ...provider, models }
      const requested = p.prefixCache === true && requestedRetention !== 'none' ? requestedRetention : undefined
      if (nativeProvider) {
        const anyCache = models.some(model => model.compat?.supportsLongCacheRetention === true)
        if (anyCache) nextProvider.cacheRetention = requested ?? provider.cacheRetention ?? 'short'
        else nextProvider.cacheRetention = 'none'
      } else if (sessionCache) {
        if (p.prefixCache === true) nextProvider.cacheRetention = requested ?? 'long'
        if (p.prefixCache === false && !models.some(model => model.compat?.supportsLongCacheRetention === true)) {
          delete nextProvider.cacheRetention
        }
      } else if (p.prefixCache === true) {
        nextProvider.cacheRetention = requested ?? 'long'
      }
      providers[providerId] = nextProvider
      return next
    })
    if (p.temperature !== undefined) await service.setTemperature(modelId, temperature)
    if (requestedReasoning !== undefined) {
      await service.setReasoningEffort(modelId, requestedReasoning === 'auto' || requestedReasoning === '' ? undefined : requestedReasoning)
    }
    reasoningCache.delete(`${providerId}/${modelId}`)
    if (sessionCache) {
      // This map is global by model id. Never erase another route's key.
      const shared = Object.entries(providerMap(piEntry(ctx).entry)).some(([id, other]) =>
        id !== providerId && other.models?.some(model => model.id === modelId))
      if (!shared && service.config().cacheKeys?.[modelId]) await service.setCacheKey(modelId, '')
    } else if (p.cacheKey !== undefined || p.prefixCache !== undefined) {
      let key = typeof p.cacheKey === 'string' ? p.cacheKey.trim() : ''
      if (nativeProvider) key = ''
      else if (key === '' && p.prefixCache === true) key = autoCacheKey(providerId, modelId)
      if (p.prefixCache === false && typeof p.cacheKey !== 'string') key = ''
      await service.setCacheKey(modelId, key)
    }
    return adminStatus(ctx, service)
  })

  route('admin-save-key', async (p) => {
    const providerId = str(p.provider, 'provider')
    const key = str(p.key, 'key')
    const credentials = ctx.get('credentials')
    if (credentials === undefined) throw new Error('credentials 服务不可用')
    const { entry } = piEntry(ctx)
    const providers = providerMap(entry)
    const provider = providers[providerId]
    if (provider === undefined) throw new Error(`provider "${providerId}" does not exist`)
    const ref = (p.apiKeyEnv ?? credentialRefFor(providerId, provider)).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) throw new Error(`credential reference "${ref}" 不是合法环境变量名`)
    await credentials.set(credentialRef(ref), key)
    if (provider.apiKeyEnv !== ref) {
      await mutateProviders(ctx, (current) => {
        const next = { ...(current[providerId] ?? {}) }
        next.apiKeyEnv = ref
        current[providerId] = next
        return next
      })
    }
    return adminStatus(ctx, service)
  })

  route('admin-add-model', async (p) => {
    const providerId = str(p.provider, 'provider')
    const modelId = str(p.model, 'model')
    await mutateProviders(ctx, (providers) => {
      const provider = providers[providerId]
      if (provider === undefined) throw new Error(`provider "${providerId}" does not exist`)
      const models = Array.isArray(provider.models) ? [...provider.models] : []
      if (models.some(candidate => candidate.id === modelId)) throw new Error(`model "${modelId}" already exists on "${providerId}"`)
      const next = { id: modelId }
      if (p.contextWindow !== undefined && p.contextWindow !== null) next.contextWindow = positiveInt(p.contextWindow, 'contextWindow')
      if (p.maxTokens !== undefined && p.maxTokens !== null) next.maxTokens = positiveInt(p.maxTokens, 'maxTokens')
      models.push(next)
      providers[providerId] = { ...provider, models }
      return next
    })
    return adminStatus(ctx, service)
  })

  route('admin-remove-model', async (p) => {
    const providerId = str(p.provider, 'provider')
    const modelId = str(p.model, 'model')
    await mutateProviders(ctx, (providers) => {
      const provider = providers[providerId]
      if (provider === undefined) throw new Error(`provider "${providerId}" does not exist`)
      const models = (Array.isArray(provider.models) ? provider.models : []).filter(candidate => candidate.id !== modelId)
      providers[providerId] = { ...provider, models }
      return { removed: `${providerId}/${modelId}` }
    })
    await service.setTemperature(modelId, undefined)
    return adminStatus(ctx, service)
  })

  route('admin-add-provider', async (p) => {
    const id = str(p.id, 'id')
    const api = str(p.api, 'api')
    if (!API_KINDS.includes(api)) throw new Error(`unsupported api "${api}"`)
    const baseURL = str(p.baseURL, 'baseURL')
    const modelId = str(p.model, 'model')
    await mutateProviders(ctx, (providers) => {
      if (providers[id] !== undefined) throw new Error(`provider "${id}" already exists`)
      const provider = { api, baseURL, models: [{ id: modelId }] }
      if (p.displayName !== undefined) provider.displayName = String(p.displayName)
      if (p.apiKeyEnv !== undefined) provider.apiKeyEnv = String(p.apiKeyEnv)
      if (p.contextWindow !== undefined && p.contextWindow !== null && p.contextWindow !== '') provider.models[0].contextWindow = positiveInt(p.contextWindow, 'contextWindow')
      providers[id] = provider
      return provider
    })
    return adminStatus(ctx, service)
  })

  route('admin-remove-provider', async (p) => {
    const id = str(p.id, 'id')
    await mutateProviders(ctx, (providers) => {
      if (providers[id] === undefined) throw new Error(`provider "${id}" does not exist`)
      delete providers[id]
      return { removed: id }
    })
    return adminStatus(ctx, service)
  })

  return () => {
    for (const dispose of disposers) dispose()
  }
}
