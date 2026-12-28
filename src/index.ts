/**
 * @fonlan/dsh-model-router host half: the virtual model-router provider.
 *
 * Registers one `model-router` LLM adapter that aggregates every configured
 * provider and model (strict model-id merge), routes each request to the
 * model's currently active provider by in-process delegation, keeps the
 * per-model provider order/active config in the entry config of this bundle
 * (dsh >= 0.1.7: the `Config` schema below is the settings document), and
 * serves the fenced JSON API the web settings page calls.
 */
import type { Context } from '@deepseek-ai/cordis'
import { ModelRouterService, RouterConfigSchema } from './server/service.js'
import { registerApiRoutes } from './server/rpc.js'
import { registerModelAdminTools } from './server/admin.js'
import { registerAdminApiRoutes } from './server/admin-api.js'
import type { RouterConfigShape } from './shared/config.js'

export const name = '@fonlan/dsh-model-router'

// The llm service is part of dsh-base (required); the settings service and
// web server are attached opportunistically so the router works in web, CLI,
// and headless profiles alike (headless profiles route by config but expose
// no settings page).
export const inject = ['llm']

// The entry config IS the router document: the settings plane writes it
// (settings page / settings.replace) and a changed config restarts this entry.
export const Config = RouterConfigSchema

export function apply(ctx: Context, config: RouterConfigShape): void {
  const service = new ModelRouterService(ctx, config)

  ctx.effect(() => {
    service.start()
    return () => service.stop()
  }, 'model-router: service')

  // Own sampling temperature for every agent request: the loop resolves its
  // call header before dispatch, so replacing it here reaches every provider
  // (including the router itself) and is recorded in the session header.
  ;(ctx as any).on('agent/request', async (_payload: any, next: any) => {
    const call: any = await next()
    const temperatures = service.config().temperatures ?? {}
    const exact = temperatures[`${call.provider}/${call.model}`]
    const bare = temperatures[call.model]
    const target = typeof exact === 'number' ? exact : typeof bare === 'number' ? bare : undefined
    const { temperature: _dropped, ...rest } = call
    return target === undefined ? rest : { ...rest, temperature: target }
  })

  // Reasoning effort is fixed at step preparation. Apply the per-model choice
  // through the public model-selection path when an Agent is created;
  // agent/request must not rewrite it afterwards.
  ;(ctx as any).on('agent/created', async (payload: any) => {
    try {
      // DSH 0.4 announces `{ agent, source, signal }`; older releases passed
      // the Agent directly. Accept both shapes so reasoning overrides survive
      // the host upgrade.
      const agent = payload?.agent ?? payload
      const model = agent?.model
      if (model === undefined || typeof model.current !== 'function' || typeof model.select !== 'function') return
      const current = model.current()
      if (current === undefined || typeof current.provider !== 'string' || typeof current.model !== 'string') return
      const efforts = service.config().reasoningEfforts ?? {}
      const effort = efforts[`${current.provider}/${current.model}`] ?? efforts[current.model]
      if (typeof effort !== 'string' || effort === '' || effort === 'auto') return
      await model.select({
        provider: current.provider,
        model: current.model,
        reasoningEffort: effort,
      })
    } catch {
      // A broken model selection must not block Agent creation.
    }
  })

  // The settings-page API only exists where a web server does.
  ctx.inject(['webServer'], (sctx) => {
    sctx.effect(() => registerApiRoutes(sctx, service), 'model-router: api routes')
    sctx.effect(() => registerAdminApiRoutes(sctx, service), 'model-router: admin api routes')
  })

  // Model/provider/API-key administration tools. Optional: profiles without
  // the tools registry still route models but expose no management surface.
  ctx.inject(['tools'], (sctx) => {
    sctx.effect(() => registerModelAdminTools(sctx, service), 'model-router: model admin tools')
  })

  // Per-model prompt-cache key injection for pi-ai's HTTP body. The adapter
  // only emits prompt_cache_key through cacheRetention+sessionId, so direct
  // provider calls get the per-model key by rewriting the outgoing body.
  // Scoped to the configured provider base URLs and JSON POST requests.
  const configEditor: any = ctx.get('configEditor')
  if (configEditor !== undefined) {
    const originalFetch = globalThis.fetch
    const providerBases = (): string[] => {
      try {
        const entry = configEditor.entries().find((candidate: any) => candidate.options.name === '@deepseek-ai/dsh-llm-pi-ai')
        const providers = entry?.options?.config?.providers ?? {}
        return Object.values(providers)
          .map((provider: any) => String(provider?.baseURL ?? '').replace(/\/+$/, ''))
          .filter(Boolean)
      } catch {
        return []
      }
    }
    const wrappedFetch = async (input: any, init?: any): Promise<Response> => {
      try {
        const url = typeof input === 'string'
          ? input
          : input && typeof input === 'object' && 'url' in input ? String(input.url) : ''
        if (url && init && typeof init.body === 'string' && String(init.method ?? 'GET').toUpperCase() === 'POST') {
          const openAiPath = /\/chat\/completions(?:\?|$)/.test(url) || /\/responses(?:\?|$)/.test(url)
          const bases = openAiPath ? providerBases() : []
          if (openAiPath && bases.some(base => url.startsWith(base))) {
            const body = JSON.parse(init.body)
            const model = body && typeof body === 'object' ? body.model : undefined
            const key = model ? service.config().cacheKeys?.[model] : undefined
            if (typeof model === 'string' && typeof key === 'string' && key.trim() !== '') {
              body.prompt_cache_key = key.trim()
              const nextInit: any = { ...init, body: JSON.stringify(body) }
              if (nextInit.headers && typeof nextInit.headers === 'object') {
                if (typeof nextInit.headers.delete === 'function' && !Array.isArray(nextInit.headers)) {
                  const headers = new Headers(nextInit.headers)
                  headers.delete('content-length')
                  nextInit.headers = headers
                } else {
                  const headers = { ...nextInit.headers }
                  for (const name of Object.keys(headers)) {
                    if (name.toLowerCase() === 'content-length') delete headers[name]
                  }
                  nextInit.headers = headers
                }
              }
              return originalFetch(input, nextInit)
            }
          }
        }
      } catch {
        // Any unexpected request shape falls through to the untouched fetch.
      }
      return originalFetch(input, init)
    }
    globalThis.fetch = wrappedFetch as typeof fetch
    ctx.effect(() => () => {
      if (globalThis.fetch === wrappedFetch) globalThis.fetch = originalFetch
    }, 'model-router: prompt cache fetch')
  }
}
