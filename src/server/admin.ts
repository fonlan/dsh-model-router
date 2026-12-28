// @ts-nocheck
// Migrated from the locally shipped v0.4.1 build (lib/admin.js) so the source
// tree can reproduce that build. The module was authored in plain ESM and
// is retained as JavaScript-compatible TypeScript; tighten its host types
// incrementally when the surrounding DSH APIs stabilise.
/**
 * Model administrator for @fonlan/dsh-model-router.
 *
 * Exposes the management surface the Settings → Models page normally owns,
 * as agent tools: provider routes and their models live in the mounted
 * `@deepseek-ai/dsh-llm-pi-ai` entry (written through `ctx.configEditor`),
 * API keys live in the credentials seam (write-only), and per-model sampling
 * temperature lives in this plugin's own router config (applied by the
 * `agent/request` listener in index.js).
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { credentialRef } from '@deepseek-ai/dsh-credentials'

/** The pi-ai adapter owns the provider dictionary every configured route lives in. */
const PI_AI = '@deepseek-ai/dsh-llm-pi-ai'
/** Protocols the pi-ai adapter accepts for a hand-declared route. */
const API_KINDS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
/** Input modalities a model may declare. */
const INPUT_KINDS = ['text', 'image']

/** Read one optional service or explain its absence. */
function need(ctx, service) {
  const found = ctx.get(service)
  if (found === undefined) throw new Error(`model-router: the "${service}" service is unavailable in this profile`)
  return found
}

/** The mounted pi-ai entry, or a clear failure when the adapter is absent. */
function piEntry(editor) {
  const entry = editor.entries().find(candidate => candidate.options.name === PI_AI)
  if (entry === undefined) throw new Error(`model-router: provider entry "${PI_AI}" is not mounted in this profile`)
  return entry
}

/** A detached copy of the configured provider dictionary. */
function providerMap(entry) {
  const config = entry.options.config ?? {}
  return { ...(config.providers ?? {}) }
}

/** Read the provider dictionary and apply a mutation through the config editor. */
async function mutateProviders(editor, mutate) {
  const entry = piEntry(editor)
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

/** Positive integer or a clear failure. */
function positiveInt(value, field) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (!Number.isInteger(number) || number <= 0) throw new Error(`model-router: "${field}" must be a positive integer`)
  return number
}

/** Validate a declared input-modality list. */
function inputKinds(value) {
  if (!Array.isArray(value) || value.length === 0) throw new Error('model-router: "input" must be a non-empty array')
  for (const kind of value) {
    if (!INPUT_KINDS.includes(kind)) throw new Error(`model-router: unknown input modality "${kind}" (expected text or image)`)
  }
  return [...new Set(value)]
}

/** Validate and normalize one model entry from a tool call. */
function sanitizeModel(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('model-router: every model entry must be an object')
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (id === '') throw new Error('model-router: every model entry requires a non-empty "id"')
  const out = { id }
  if (raw.name !== undefined) out.name = String(raw.name)
  if (raw.contextWindow !== undefined) out.contextWindow = positiveInt(raw.contextWindow, 'contextWindow')
  if (raw.maxTokens !== undefined) out.maxTokens = positiveInt(raw.maxTokens, 'maxTokens')
  if (raw.input !== undefined) out.input = inputKinds(raw.input)
  if (raw.reasoningEfforts !== undefined) out.reasoningEfforts = raw.reasoningEfforts
  if (raw.compat !== undefined) out.compat = raw.compat
  return out
}

/** The credential reference a route uses, deriving one when it has none. */
function credentialRefFor(providerId, provider) {
  const declared = typeof provider?.apiKeyEnv === 'string' ? provider.apiKeyEnv.trim() : ''
  if (declared !== '') return declared
  const stem = providerId.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
  return `${/^[0-9]/.test(stem) ? 'MODEL_' : ''}${stem}_API_KEY`
}

/** Resolve the effective temperature for one request route. */
function lookupTemperature(temperatures, provider, model) {
  const exact = temperatures[`${provider}/${model}`]
  if (typeof exact === 'number') return exact
  const bare = temperatures[model]
  if (typeof bare === 'number') return bare
  return undefined
}

/** The JSON text renderer shared by every tool. */
const renderJson = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]

/**
 * Register the model administration tools on one context.
 * @param ctx - context carrying the tools registry (and, optionally, the
 *   config editor, credentials, settings and model-selection services).
 * @param service - the live router service that owns the temperature map.
 * @returns a disposer that unregisters every tool.
 */
export function registerModelAdminTools(ctx, service) {
  const disposers = []
  const register = definition => disposers.push(ctx.tools.register(definition))

  const temperatures = () => service.config().temperatures ?? {}

  /** Build the read-only status view shared by the status tool. */
  async function status(providerFilter) {
    const editor = need(ctx, 'configEditor')
    const entry = piEntry(editor)
    const providers = providerMap(entry)
    const credentials = ctx.get('credentials')
    const rows = []
    for (const [id, provider] of Object.entries(providers)) {
      if (providerFilter !== undefined && id !== providerFilter) continue
      let keyConfigured = null
      let keyWritable = null
      let keyMasked = null
      if (credentials !== undefined) {
        try {
          const info = await credentials.describe(credentialRef(credentialRefFor(id, provider)))
          keyConfigured = info.configured
          keyWritable = info.writable
          keyMasked = info.masked ?? null
        } catch {
          // A malformed reference must not hide the rest of the provider row.
        }
      }
      rows.push({
        id,
        displayName: provider.displayName ?? id,
        api: provider.api ?? null,
        baseURL: provider.baseURL ?? null,
        apiKeyEnv: provider.apiKeyEnv ?? null,
        keyConfigured,
        keyWritable,
        keyMasked,
        models: (Array.isArray(provider.models) ? provider.models : []).map(model => ({
          id: model.id,
          name: model.name ?? model.id,
          contextWindow: model.contextWindow ?? null,
          maxTokens: model.maxTokens ?? null,
          temperature: lookupTemperature(temperatures(), id, model.id) ?? null,
        })),
      })
    }
    const defaultModel = ctx.get('agentDefaultModel')?.currentSelection() ?? null
    return { defaultModel, temperatures: temperatures(), providers: rows }
  }

  register(defineTool({
    name: 'model_admin_status',
    description: 'List configured LLM providers and their models: display name, protocol, endpoint, API-key status, context window, max output tokens, and the per-model temperature. Also shows the default model. Read-only; call it before changing anything.',
    parameters: {
      provider: { type: 'string', description: 'Optional provider id; omit to list every provider.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args) {
      return status(args.provider)
    },
  }))

  register(defineTool({
    name: 'model_admin_provider',
    description: 'Create, update, or remove one pi-ai model provider route. Upsert merges the given fields into the provider; when "models" is given it replaces that provider\'s complete model list. Changes are written to the profile configuration and apply to the next request. Use model_admin_model to change one model at a time.',
    parameters: {
      action: { type: 'string', required: true, enum: ['upsert', 'remove'], description: 'upsert: create or update. remove: delete the provider route.' },
      provider: { type: 'string', required: true, description: 'Provider id (route key), e.g. "deepseek-cn".' },
      displayName: { type: 'string', description: 'Human-readable provider name for selectors.' },
      api: { type: 'string', enum: API_KINDS, description: 'Protocol; required when declaring a route pi-ai does not already know.' },
      baseURL: { type: 'string', description: 'Endpoint root for every model on this route.' },
      apiKeyEnv: { type: 'string', description: 'Credential reference name (e.g. MY_PROVIDER_KEY); the key itself is stored separately with model_admin_key.' },
      models: {
        type: 'array',
        description: 'Complete model list for this provider. Omit to keep the current list.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Provider-local model id sent to the API.' },
            name: { type: 'string', description: 'Display name.' },
            contextWindow: { type: 'integer', description: 'Input context window in tokens.' },
            maxTokens: { type: 'integer', description: 'Maximum output tokens.' },
            input: { type: 'array', items: { type: 'string', enum: INPUT_KINDS }, description: 'Accepted input modalities.' },
            reasoningEfforts: { type: 'json', description: 'Reasoning-effort map, or false for a non-reasoning model.' },
          },
        },
      },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args) {
      const editor = need(ctx, 'configEditor')
      const id = args.provider.trim()
      if (id === '') throw new Error('model-router: "provider" must be a non-empty id')
      if (args.action === 'remove') {
        return mutateProviders(editor, (providers) => {
          if (providers[id] === undefined) throw new Error(`model-router: provider "${id}" does not exist`)
          delete providers[id]
          return { removed: id }
        })
      }
      if (args.api !== undefined && !API_KINDS.includes(args.api)) {
        throw new Error(`model-router: unsupported api "${args.api}"`)
      }
      return mutateProviders(editor, (providers) => {
        const next = { ...(providers[id] ?? {}) }
        if (args.displayName !== undefined) next.displayName = args.displayName
        if (args.api !== undefined) next.api = args.api
        if (args.baseURL !== undefined) next.baseURL = args.baseURL
        if (args.apiKeyEnv !== undefined) next.apiKeyEnv = args.apiKeyEnv
        if (args.models !== undefined) next.models = args.models.map(sanitizeModel)
        providers[id] = next
        return {
          provider: id,
          displayName: next.displayName ?? id,
          api: next.api ?? null,
          baseURL: next.baseURL ?? null,
          apiKeyEnv: next.apiKeyEnv ?? null,
          models: (next.models ?? []).map(model => model.id),
        }
      })
    },
  }))

  register(defineTool({
    name: 'model_admin_model',
    description: 'Add, update, or remove one model inside an existing provider. Upsert merges the given fields into that model (other fields are preserved) and creates it when missing; omit a field to leave it unchanged. Applies to the next request.',
    parameters: {
      action: { type: 'string', required: true, enum: ['upsert', 'remove'], description: 'upsert: create or update the model. remove: delete it from this provider.' },
      provider: { type: 'string', required: true, description: 'Provider id that owns the model.' },
      model: { type: 'string', required: true, description: 'Provider-local model id.' },
      name: { type: 'string', description: 'Display name.' },
      contextWindow: { type: 'integer', description: 'Input context window in tokens (positive).' },
      maxTokens: { type: 'integer', description: 'Maximum output tokens (positive).' },
      input: { type: 'array', items: { type: 'string', enum: INPUT_KINDS }, description: 'Accepted input modalities.' },
      reasoningEfforts: { type: 'json', description: 'Reasoning-effort map, or false for a non-reasoning model.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args) {
      const editor = need(ctx, 'configEditor')
      const providerId = args.provider.trim()
      const modelId = args.model.trim()
      if (providerId === '' || modelId === '') throw new Error('model-router: provider and model must be non-empty')
      return mutateProviders(editor, (providers) => {
        const provider = providers[providerId]
        if (provider === undefined) throw new Error(`model-router: provider "${providerId}" does not exist`)
        const models = Array.isArray(provider.models) ? [...provider.models] : []
        const at = models.findIndex(candidate => candidate.id === modelId)
        if (args.action === 'remove') {
          if (at < 0) throw new Error(`model-router: model "${modelId}" does not exist on provider "${providerId}"`)
          models.splice(at, 1)
          providers[providerId] = { ...provider, models }
          return { removed: `${providerId}/${modelId}` }
        }
        const next = { ...(at >= 0 ? models[at] : { id: modelId }) }
        if (args.name !== undefined) next.name = args.name
        if (args.contextWindow !== undefined) next.contextWindow = positiveInt(args.contextWindow, 'contextWindow')
        if (args.maxTokens !== undefined) next.maxTokens = positiveInt(args.maxTokens, 'maxTokens')
        if (args.input !== undefined) next.input = inputKinds(args.input)
        if (args.reasoningEfforts !== undefined) next.reasoningEfforts = args.reasoningEfforts
        if (at >= 0) models[at] = next
        else models.push(next)
        providers[providerId] = { ...provider, models }
        return { model: next }
      })
    },
  }))

  register(defineTool({
    name: 'model_admin_key',
    description: 'Store or remove the API key for one provider. The key is written write-only through the credential store under the provider\'s apiKeyEnv reference (derived when the provider has none) and is never returned. The stored key takes effect on the next request; it outranks a .env value with the same name.',
    parameters: {
      action: { type: 'string', required: true, enum: ['set', 'unset'], description: 'set: store the key. unset: remove the stored key.' },
      provider: { type: 'string', required: true, description: 'Provider id whose key to change.' },
      key: { type: 'string', description: 'The raw API key. Required for "set"; it is stored, never echoed.' },
      apiKeyEnv: { type: 'string', description: 'Optional credential reference to use instead of the provider\'s current/derived one.' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args) {
      const editor = need(ctx, 'configEditor')
      const credentials = need(ctx, 'credentials')
      const providerId = args.provider.trim()
      if (providerId === '') throw new Error('model-router: "provider" must be a non-empty id')
      const entry = piEntry(editor)
      const providers = providerMap(entry)
      const provider = providers[providerId]
      if (provider === undefined) throw new Error(`model-router: provider "${providerId}" does not exist`)
      const ref = (args.apiKeyEnv ?? credentialRefFor(providerId, provider)).trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) throw new Error(`model-router: credential reference "${ref}" is not a valid environment-variable name`)
      if (args.action === 'unset') {
        await credentials.unset(credentialRef(ref))
        return { provider: providerId, ref, configured: false }
      }
      const value = typeof args.key === 'string' ? args.key.trim() : ''
      if (value === '') throw new Error('model-router: "key" must be a non-empty string')
      await credentials.set(credentialRef(ref), value)
      if (provider.apiKeyEnv !== ref) {
        await mutateProviders(editor, (current) => {
          const next = { ...(current[providerId] ?? {}) }
          next.apiKeyEnv = ref
          current[providerId] = next
          return { provider: providerId, apiKeyEnv: ref }
        })
      }
      return { provider: providerId, ref, configured: true }
    },
  }))

  register(defineTool({
    name: 'model_admin_temperature',
    description: 'Set or clear the sampling temperature applied to requests for one model. Stored in the router configuration and applied to every provider route (including model-router) on the next request, and logged in the session request header. Use provider to scope the override to one route; omit it to apply to any provider serving that model id.',
    parameters: {
      action: { type: 'string', required: true, enum: ['set', 'clear'], description: 'set: store a temperature. clear: remove it.' },
      model: { type: 'string', required: true, description: 'Model id as requested (for model-router this is the merged id, e.g. deepseek-v4-pro).' },
      temperature: { type: 'number', description: 'Required for "set": 0–2. Lower is more deterministic, higher is more varied.' },
      provider: { type: 'string', description: 'Optional provider id to scope the override (e.g. gpt or model-router).' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args) {
      const model = args.model.trim()
      if (model === '') throw new Error('model-router: "model" must be a non-empty id')
      const provider = typeof args.provider === 'string' && args.provider.trim() !== '' ? args.provider.trim() : undefined
      const key = provider === undefined ? model : `${provider}/${model}`
      if (args.action === 'clear') {
        await service.setTemperature(key, undefined)
      } else {
        const value = Number(args.temperature)
        if (!Number.isFinite(value) || value < 0 || value > 2) throw new Error('model-router: "temperature" must be a number from 0 through 2')
        await service.setTemperature(key, value)
      }
      return {
        key,
        temperature: temperatures()[key] ?? null,
        effective: lookupTemperature(temperatures(), provider ?? '', model) ?? null,
        temperatures: temperatures(),
      }
    },
  }))

  register(defineTool({
    name: 'model_admin_select',
    description: 'Select the model used by the current conversation and/or the default model for new conversations. Use it after adding or switching a provider/model. The session switch resumes the current session; the default applies to newly created sessions.',
    parameters: {
      provider: { type: 'string', required: true, description: 'Provider id or "model-router".' },
      model: { type: 'string', required: true, description: 'Model id, e.g. deepseek-v4-pro.' },
      reasoningEffort: { type: 'string', description: 'Optional reasoning effort id supported by the model.' },
      applyTo: { type: 'string', enum: ['session', 'default', 'both'], description: 'Where to apply. Defaults to "session".' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args, exec) {
      const provider = args.provider.trim()
      const model = args.model.trim()
      if (provider === '' || model === '') throw new Error('model-router: provider and model must be non-empty')
      const applyTo = args.applyTo ?? 'session'
      const selection = { provider, model, ...(args.reasoningEffort === undefined ? {} : { reasoningEffort: args.reasoningEffort }) }
      const applied = []
      if (applyTo === 'session' || applyTo === 'both') {
        const sessions = need(ctx, 'sessionController')
        const agent = exec.agent
        if (agent === undefined) throw new Error('model-router: no owning session for the session switch')
        await sessions.selectModel({ sessionId: agent.session.id, ...selection })
        applied.push('session')
      }
      if (applyTo === 'default' || applyTo === 'both') {
        const defaults = need(ctx, 'agentDefaultModel')
        await defaults.saveSelection(selection)
        applied.push('default')
      }
      return { selection, applied }
    },
  }))

  return () => {
    for (const dispose of disposers) dispose()
  }
}
