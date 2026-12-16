/**
 * Host half of dsh-provider-model-list.
 *
 * Wraps the LLM service's model discovery so a provider with a configured
 * script answers the Models page's "Get available models" action from that
 * script instead of the built-in fixed URL/parser. The Client half renders one
 * row per configured provider in Settings and edits scripts through the
 * three routes below.
 */
import {
  DEFAULT_TIMEOUT_MS,
  ModelDiscoveryError,
  runModelDiscovery,
  validateModelScript,
} from './lib/core.js'
import { PRESETS } from './lib/presets.js'

const ROUTE_PREFIX = '/api/provider-model-list'
const MAX_REQUEST_BYTES = 1024 * 1024
const MIN_TIMEOUT_MS = 1000
const MAX_TIMEOUT_MS = 120_000

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function service(ctx, name) {
  try {
    if (typeof ctx?.get === 'function') {
      const found = ctx.get(name)
      if (found !== undefined && found !== null) return found
    }
  } catch {
    /* service is not mounted */
  }
  return ctx?.[name]
}

function log(ctx, level, message) {
  try {
    const logger = ctx?.logger
    if (logger !== undefined && typeof logger[level] === 'function') {
      logger[level](`[provider-model-list] ${message}`)
    }
  } catch {
    /* logging must never break the plugin */
  }
}

function writeJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_REQUEST_BYTES) {
        reject(new Error('Request body is too large.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        reject(new Error('Request body is required.'))
        return
      }
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!isPlainObject(body)) {
          reject(new Error('Request body must be a JSON object.'))
          return
        }
        resolve(body)
      } catch {
        reject(new Error('Request body is not valid JSON.'))
      }
    })
    req.on('error', reject)
  })
}

function mergeDeep(base, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch
  const out = { ...(isPlainObject(base) ? base : {}) }
  for (const [key, value] of Object.entries(patch)) {
    out[key] = key in out ? mergeDeep(out[key], value) : value
  }
  return out
}

function normalizeConfig(rawConfig) {
  const raw = isPlainObject(rawConfig) ? rawConfig : {}
  const numericTimeout = Number(raw.timeoutMs)
  const timeoutMs = Number.isFinite(numericTimeout) && numericTimeout > 0
    ? Math.min(Math.max(Math.trunc(numericTimeout), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS)
    : DEFAULT_TIMEOUT_MS
  const scripts = {}
  if (isPlainObject(raw.scripts)) {
    for (const [provider, script] of Object.entries(raw.scripts)) {
      if (typeof provider === 'string' && provider.trim() !== '' && typeof script === 'string' && script.trim() !== '') {
        scripts[provider] = script
      }
    }
  }
  return { enabled: raw.enabled !== false, timeoutMs, scripts }
}

function pickString(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim()
  }
  return undefined
}

function looksLikeProviderProfile(value) {
  if (!isPlainObject(value)) return false
  return ['baseURL', 'baseUrl', 'base_url', 'endpoint', 'apiKeyEnv', 'apiKeyRef', 'models', 'api', 'headers']
    .some(key => key in value)
}

/**
 * Collect provider profiles from arbitrary plugin-row configs. It recognizes
 * both the llm-pi-ai dictionary shape `{ providers: { id: { ... } } }` and a
 * pi-ai provider row whose own config carries `provider` plus profile fields.
 */
function collectProviderDefs(node, out, depth = 0) {
  if (!isPlainObject(node) || depth > 6) return out
  if (typeof node.provider === 'string' && looksLikeProviderProfile(node)) {
    const id = node.provider
    out.set(id, { ...(out.get(id) ?? {}), ...node })
  }
  for (const [key, value] of Object.entries(node)) {
    if (!isPlainObject(value)) continue
    if (key === 'providers') {
      for (const [id, def] of Object.entries(value)) {
        if (!looksLikeProviderProfile(def)) continue
        out.set(id, { ...(out.get(id) ?? {}), ...def })
      }
      continue
    }
    collectProviderDefs(value, out, depth + 1)
  }
  return out
}

/**
 * Providers known to this profile, keyed by route id. A configured route is
 * preferred; a script whose provider is no longer configured still appears so
 * the settings page can remove it.
 */
async function providerMap(ctx, config) {
  const found = new Map()
  try {
    const rows = service(ctx, 'configEditor')?.configuration?.() ?? []
    for (const row of rows) {
      collectProviderDefs(mergeDeep(row?.inherited ?? {}, row?.override ?? {}), found)
    }
  } catch (error) {
    log(ctx, 'warn', `could not read provider configuration: ${String(error?.message ?? error)}`)
  }
  const directory = new Map()
  try {
    for (const entry of service(ctx, 'llm')?.listConfigurableProviders?.() ?? []) {
      if (isPlainObject(entry) && typeof entry.provider === 'string') directory.set(entry.provider, entry)
    }
  } catch {
    /* the llm service is optional for the settings page */
  }
  const ids = new Set([...found.keys(), ...Object.keys(config.scripts)])
  const providers = new Map()
  for (const id of ids) {
    const def = found.get(id) ?? {}
    const entry = directory.get(id)
    providers.set(id, {
      id,
      name: pickString(def.displayName, def.name, entry?.displayName, id) ?? id,
      baseURL: pickString(def.baseURL, def.baseUrl, def.base_url, def.endpoint, entry?.defaultBaseURL),
      apiKeyEnv: pickString(def.apiKeyEnv, def.apiKeyRef),
      headers: isPlainObject(def.headers) ? def.headers : undefined,
      hasScript: typeof config.scripts[id] === 'string',
    })
  }
  return providers
}

async function resolveCredential(ctx, ref) {
  if (typeof ref !== 'string' || ref === '') return undefined
  const credentials = service(ctx, 'credentials')
  if (credentials === undefined || typeof credentials.resolve !== 'function') return undefined
  try {
    const resolved = await credentials.resolve(ref)
    const value = typeof resolved === 'string' ? resolved : resolved?.value
    return typeof value === 'string' && value !== '' ? value : undefined
  } catch {
    return undefined
  }
}

async function credentialConfigured(ctx, ref) {
  if (typeof ref !== 'string' || ref === '') return undefined
  const credentials = service(ctx, 'credentials')
  if (credentials === undefined || typeof credentials.describe !== 'function') return undefined
  try {
    const info = await credentials.describe(ref)
    return info?.configured === true
  } catch {
    return undefined
  }
}

async function providerViews(ctx, config) {
  const providers = await providerMap(ctx, config)
  const views = []
  for (const provider of providers.values()) {
    views.push({
      id: provider.id,
      name: provider.name,
      baseURL: provider.baseURL,
      apiKeyEnv: provider.apiKeyEnv,
      keyConfigured: await credentialConfigured(ctx, provider.apiKeyEnv),
      hasScript: provider.hasScript,
    })
  }
  views.sort((a, b) => a.id.localeCompare(b.id))
  return views
}

function errorStatus(error) {
  if (error instanceof ModelDiscoveryError) {
    if (error.stage === 'network' || error.stage === 'response') return 502
    return 400
  }
  return 500
}

function errorBody(error) {
  const body = {
    ok: false,
    stage: error instanceof ModelDiscoveryError ? error.stage : 'internal',
    error: error instanceof Error ? error.message : String(error),
  }
  if (error !== null && typeof error === 'object' && error.meta !== undefined) body.meta = error.meta
  return body
}

function errorMessage(error, secret) {
  if (error instanceof Error) {
    let message = error.message
    if (typeof secret === 'string' && secret.length >= 4) message = message.split(secret).join('[redacted]')
    return message
  }
  return String(error)
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)

  if (config.enabled) {
    ctx.inject(['llm'], (scoped) => {
      scoped.effect(() => {
        const llm = scoped.llm
        const original = llm?.discoverModels
        if (typeof original !== 'function') return undefined
        const wrapped = async function discoverModelsWithScripts(settingsNs, request, signal) {
          const provider = pickString(request?.provider)
          const script = provider === undefined ? undefined : config.scripts[provider]
          if (typeof script !== 'string') return original.call(this, settingsNs, request, signal)
          try {
            const providers = await providerMap(ctx, config)
            const info = providers.get(provider)
            const baseURL = pickString(request?.baseURL, info?.baseURL)
            const typedKey = typeof request?.apiKey === 'string' && request.apiKey.trim() !== ''
              ? request.apiKey.trim()
              : undefined
            const apiKey = typedKey ?? await resolveCredential(ctx, info?.apiKeyEnv)
            const result = await runModelDiscovery({
              script,
              baseUrl: baseURL,
              apiKey,
              provider,
              timeoutMs: config.timeoutMs,
              signal,
              defaultHeaders: info?.headers,
            })
            return result.models
          } catch (error) {
            throw new Error(
              `The provider model-list request for "${provider}" failed: ${errorMessage(error, request?.apiKey)}`,
              { cause: error },
            )
          }
        }
        llm.discoverModels = wrapped
        return () => {
          if (llm.discoverModels === wrapped) llm.discoverModels = original
        }
      }, 'provider-model-list: wrap llm.discoverModels')
    })
  } else {
    log(ctx, 'info', 'scripted model-list discovery is disabled; the settings page still edits and tests scripts')
  }

  ctx.inject(['webServer'], (scoped) => {
    scoped.effect(() => {
      const writeError = (res, error) => {
        writeJson(res, errorStatus(error), errorBody(error))
      }

      const state = async (req, res) => {
        if (req.method !== 'GET') {
          writeJson(res, 405, { ok: false, error: 'Use GET.' })
          return
        }
        try {
          writeJson(res, 200, {
            ok: true,
            enabled: config.enabled,
            timeoutMs: config.timeoutMs,
            scripts: config.scripts,
            presets: PRESETS,
            providers: await providerViews(ctx, config),
          })
        } catch (error) {
          writeError(res, error)
        }
      }

      const test = async (req, res) => {
        if (req.method !== 'POST') {
          writeJson(res, 405, { ok: false, error: 'Use POST.' })
          return
        }
        let body
        try {
          body = await readJsonBody(req)
        } catch (error) {
          writeJson(res, 400, { ok: false, stage: 'request', error: error instanceof Error ? error.message : String(error) })
          return
        }
        const provider = pickString(body.provider)
        if (provider === undefined) {
          writeJson(res, 400, { ok: false, stage: 'request', error: 'A provider id is required.' })
          return
        }
        const script = typeof body.script === 'string' && body.script.trim() !== ''
          ? body.script
          : config.scripts[provider]
        if (typeof script !== 'string' || script.trim() === '') {
          writeJson(res, 400, { ok: false, stage: 'script', error: 'Configure or paste a model-list script first.' })
          return
        }
        try {
          const providers = await providerMap(ctx, config)
          const info = providers.get(provider)
          const apiKey = await resolveCredential(ctx, info?.apiKeyEnv)
          const result = await runModelDiscovery({
            script,
            baseUrl: info?.baseURL,
            apiKey,
            provider,
            timeoutMs: config.timeoutMs,
            defaultHeaders: info?.headers,
          })
          writeJson(res, 200, { ok: true, models: result.models, meta: result.meta })
        } catch (error) {
          writeError(res, error)
        }
      }

      const save = async (req, res) => {
        if (req.method !== 'POST') {
          writeJson(res, 405, { ok: false, error: 'Use POST.' })
          return
        }
        let body
        try {
          body = await readJsonBody(req)
        } catch (error) {
          writeJson(res, 400, { ok: false, stage: 'request', error: error instanceof Error ? error.message : String(error) })
          return
        }
        const provider = pickString(body.provider)
        if (provider === undefined) {
          writeJson(res, 400, { ok: false, stage: 'request', error: 'A provider id is required.' })
          return
        }
        if (!Object.prototype.hasOwnProperty.call(body, 'script') || (body.script !== null && typeof body.script !== 'string')) {
          writeJson(res, 400, { ok: false, stage: 'request', error: 'script must be a string, or null to remove the script.' })
          return
        }
        const remove = body.script === null || body.script === ''
        if (!remove) {
          try {
            validateModelScript(body.script)
          } catch (error) {
            writeJson(res, 400, { ok: false, stage: 'script', error: error instanceof Error ? error.message : String(error) })
            return
          }
        }
        const editor = service(ctx, 'configEditor')
        const entry = ctx.fiber?.entry
        if (editor === undefined || typeof editor.edit !== 'function' || entry === undefined) {
          writeJson(res, 503, {
            ok: false,
            stage: 'config',
            error: 'This profile cannot save plugin configuration (the config editor or plugin row is unavailable).',
          })
          return
        }
        try {
          await editor.edit(entry, (current) => {
            const scripts = isPlainObject(current?.scripts) ? { ...current.scripts } : {}
            if (remove) delete scripts[provider]
            else scripts[provider] = body.script
            return { ...(isPlainObject(current) ? current : {}), scripts }
          })
          writeJson(res, 200, { ok: true, provider, saved: !remove })
        } catch (error) {
          writeError(res, error)
        }
      }

      const disposers = [
        scoped.webServer.register({ kind: 'exact', path: `${ROUTE_PREFIX}/state`, handler: state }),
        scoped.webServer.register({ kind: 'exact', path: `${ROUTE_PREFIX}/test`, handler: test }),
        scoped.webServer.register({ kind: 'exact', path: `${ROUTE_PREFIX}/save`, handler: save }),
      ]
      return () => {
        for (const dispose of disposers) {
          try {
            dispose()
          } catch {
            /* already disposed */
          }
        }
      }
    }, 'provider-model-list: HTTP routes')
  })
}
