import vm from 'node:vm'

export const DEFAULT_TIMEOUT_MS = 20_000
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
export const SCRIPT_TIMEOUT_MS = 5_000
export const MAX_SCRIPT_LENGTH = 200_000

/** An error with the phase that failed, so the settings page can explain a bad script. */
export class ModelDiscoveryError extends Error {
  constructor(message, stage = 'model-list', options) {
    super(message, options)
    this.name = 'ModelDiscoveryError'
    this.stage = stage
  }
}

/** Remove secret values from anything that may reach a browser or the Session log. */
export function redact(value, secrets) {
  let text = String(value ?? '')
  const list = [...new Set((secrets ?? []).filter(secret => typeof secret === 'string' && secret.length >= 4))]
    .sort((a, b) => b.length - a.length)
  for (const secret of list) text = text.split(secret).join('[redacted]')
  return text
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeBaseUrl(baseUrl) {
  return typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : ''
}

/**
 * Values substituted into a script sit inside JavaScript string literals.
 * Escape them for that position so an API key containing a quote or backslash
 * cannot break out of the literal.
 */
function escapeStringContent(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function interpolateScript(script, vars) {
  return String(script).replace(/\{\{\s*(baseUrl|apiKey|provider)\s*\}\}/g, (_match, name) => (
    escapeStringContent(vars?.[name] ?? '')
  ))
}

function validateDefinition(definition) {
  if (!isPlainObject(definition)) {
    throw new ModelDiscoveryError(
      'The script must evaluate to an object shaped like ({ request: { url, method, headers }, extractor: function (response) { ... } }).',
      'script',
    )
  }
  if (!isPlainObject(definition.request)) {
    throw new ModelDiscoveryError('The script has no "request" object.', 'script')
  }
  if (typeof definition.request.url !== 'string' || definition.request.url.trim() === '') {
    throw new ModelDiscoveryError('The script\'s "request.url" must be a non-empty string.', 'script')
  }
  if (typeof definition.extractor !== 'function') {
    throw new ModelDiscoveryError('The script\'s "extractor" must be a function.', 'script')
  }
  return definition
}

/**
 * Compile one request/extractor script into the definition and a callable
 * extractor. Both the definition evaluation and the extractor call run in a
 * fresh V8 context with a timeout. A context is not a security boundary:
 * scripts execute on the Host under the plugin's permissions, so only save
 * scripts you trust.
 */
export function compileScript(script, vars, options = {}) {
  if (typeof script !== 'string' || script.trim() === '') {
    throw new ModelDiscoveryError('The model-list script must be a non-empty string.', 'script')
  }
  if (script.length > MAX_SCRIPT_LENGTH) {
    throw new ModelDiscoveryError(`The model-list script is longer than ${MAX_SCRIPT_LENGTH} characters.`, 'script')
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : SCRIPT_TIMEOUT_MS
  const secrets = options.secrets ?? []
  const context = vm.createContext(Object.create(null))
  let definition
  try {
    definition = vm.runInContext(`(${interpolateScript(script, vars)})`, context, { timeout: timeoutMs })
  } catch (error) {
    throw new ModelDiscoveryError(
      `The script could not be evaluated: ${redact(error instanceof Error ? error.message : String(error), secrets)}`,
      'script',
      { cause: error },
    )
  }
  validateDefinition(definition)
  const extract = async (response) => {
    context.__dshDiscoveryDefinition = definition
    context.__dshDiscoveryResponse = response
    try {
      const result = vm.runInContext(
        '__dshDiscoveryDefinition.extractor(__dshDiscoveryResponse)',
        context,
        { timeout: timeoutMs },
      )
      return await result
    } catch (error) {
      throw new ModelDiscoveryError(
        `The extractor failed: ${redact(error instanceof Error ? error.message : String(error), secrets)}`,
        'extract',
        { cause: error },
      )
    } finally {
      delete context.__dshDiscoveryDefinition
      delete context.__dshDiscoveryResponse
    }
  }
  return { definition, request: definition.request, extract }
}

function resolveUrl(baseUrl, rawUrl) {
  const raw = String(rawUrl).trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw
  if (typeof baseUrl !== 'string' || baseUrl === '') {
    throw new ModelDiscoveryError('The script\'s request URL is relative, but the provider has no base URL. Use an absolute URL or configure the provider base URL first.', 'request')
  }
  return `${baseUrl.replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`
}

function assertHttpUrl(url, secrets) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new ModelDiscoveryError(`The resolved model-list URL is not valid: ${redact(url, secrets)}`, 'request')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ModelDiscoveryError('The model-list URL must use http or https.', 'request')
  }
}

const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

function collectHeaders(...sources) {
  const entries = new Map()
  for (const source of sources) {
    if (!isPlainObject(source)) continue
    for (const [rawName, rawValue] of Object.entries(source)) {
      if (rawValue === undefined || rawValue === null) continue
      const name = String(rawName)
      if (!HEADER_NAME.test(name)) {
        throw new ModelDiscoveryError('The script\'s request.headers contains an invalid header name.', 'script')
      }
      const value = String(rawValue)
      if (/[\r\n]/.test(value)) {
        throw new ModelDiscoveryError('The script\'s request.headers contains a value with a line break.', 'script')
      }
      entries.set(name.toLowerCase(), { name, value })
    }
  }
  return entries
}

function buildRequest(compiled, options) {
  const { definition } = compiled
  const request = definition.request
  const url = resolveUrl(options.baseUrl, request.url)
  assertHttpUrl(url, options.secrets)
  const method = String(request.method ?? 'GET').trim().toUpperCase()
  if (!/^[A-Z]+$/.test(method)) {
    throw new ModelDiscoveryError('The script\'s "request.method" must be an HTTP method name.', 'script')
  }
  let body
  if (request.body !== undefined && request.body !== null) {
    if (method === 'GET' || method === 'HEAD') {
      throw new ModelDiscoveryError('The script\'s "request.body" cannot be used with GET or HEAD.', 'script')
    }
    if (typeof request.body === 'string') {
      body = request.body
    } else if (isPlainObject(request.body)) {
      body = JSON.stringify(request.body)
    } else {
      throw new ModelDiscoveryError('The script\'s "request.body" must be a string or a JSON object.', 'script')
    }
  }
  const headers = collectHeaders(options.defaultHeaders, request.headers)
  if (!headers.has('accept')) headers.set('accept', { name: 'Accept', value: 'application/json' })
  if (body !== undefined && isPlainObject(request.body) && !headers.has('content-type')) {
    headers.set('content-type', { name: 'Content-Type', value: 'application/json' })
  }
  return {
    url,
    method,
    headers: Object.fromEntries([...headers.values()].map(entry => [entry.name, entry.value])),
    ...body === undefined ? {} : { body },
  }
}

const SENSITIVE_HEADER = /authorization|api[-_]?key|token|secret/i

function collectSecrets(apiKey, ...headerSets) {
  const secrets = new Set()
  if (typeof apiKey === 'string' && apiKey.length >= 4) secrets.add(apiKey)
  for (const headers of headerSets) {
    if (!isPlainObject(headers)) continue
    for (const [name, value] of Object.entries(headers)) {
      if (SENSITIVE_HEADER.test(name) && typeof value === 'string' && value.length >= 4) secrets.add(value)
    }
  }
  return [...secrets]
}

async function readBoundedText(response, url, maxBytes, secrets) {
  const tooLarge = () => new ModelDiscoveryError(
    `${redact(url, secrets)} answered with more than ${maxBytes} bytes.`,
    'response',
  )
  const declared = Number(response.headers?.get?.('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel?.()
    throw tooLarge()
  }
  if (response.body === null || response.body === undefined) return ''
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) throw tooLarge()
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(body)
}

function pickString(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim()
  }
  return undefined
}

function pickPositiveInt(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0) return candidate
    if (typeof candidate === 'string' && /^\d+$/.test(candidate.trim())) {
      const value = Number(candidate.trim())
      if (Number.isInteger(value) && value > 0) return value
    }
  }
  return undefined
}

function normalizeInputModalities(value) {
  if (value === undefined || value === null) return undefined
  const list = Array.isArray(value) ? value : [value]
  const out = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const lower = item.trim().toLowerCase()
    if (lower === 'text' && !out.includes('text')) out.push('text')
    if ((lower === 'image' || lower.startsWith('image/')) && !out.includes('image')) out.push('image')
  }
  return out.length === 0 ? undefined : out
}

function normalizeRecord(raw) {
  if (typeof raw === 'string') {
    const id = raw.trim()
    return id === '' ? undefined : { id, name: id }
  }
  if (!isPlainObject(raw)) return undefined
  const id = pickString(raw.id, raw.model, raw.slug)
  if (id === undefined) return undefined
  const name = pickString(raw.name, raw.display_name, raw.displayName, raw.model_name) ?? id
  const contextWindow = pickPositiveInt(
    raw.contextWindow,
    raw.context_window,
    raw.context_length,
    raw.contextLength,
    raw.max_input_tokens,
    raw.maxInputTokens,
    raw.maxContextTokens,
    isPlainObject(raw.limit) ? raw.limit.context : undefined,
    isPlainObject(raw.limits) ? raw.limits.context_window : undefined,
  )
  const maxTokens = pickPositiveInt(
    raw.maxTokens,
    raw.max_tokens,
    raw.maxOutputTokens,
    raw.max_output_tokens,
    raw.max_completion_tokens,
    isPlainObject(raw.limit) ? raw.limit.output : undefined,
    isPlainObject(raw.top_provider) ? raw.top_provider.max_completion_tokens : undefined,
  )
  const inputModalities = normalizeInputModalities(
    raw.inputModalities
      ?? raw.input_modalities
      ?? raw.input
      ?? raw.modalities
      ?? (isPlainObject(raw.architecture) ? raw.architecture.input_modalities : undefined),
  )
  return {
    id,
    name,
    ...contextWindow === undefined ? {} : { contextWindow },
    ...maxTokens === undefined ? {} : { maxTokens },
    ...inputModalities === undefined ? {} : { inputModalities },
  }
}

function rowsOf(value) {
  if (Array.isArray(value)) return value
  if (!isPlainObject(value)) return undefined
  if (Array.isArray(value.data)) return value.data
  if (Array.isArray(value.models)) return value.models
  if (isPlainObject(value.models)) {
    return Object.entries(value.models)
      .filter(([, entry]) => isPlainObject(entry))
      .map(([key, entry]) => ({ ...entry, id: key }))
  }
  return undefined
}

/**
 * Normalize the value an extractor returned. The common gateway envelopes
 * (top-level array, `data` array, `models` array or map) are accepted; an
 * extractor may also map the provider's fields itself. Entries without an id
 * are skipped, duplicate ids keep their first occurrence.
 */
export function normalizeModelList(value) {
  const rows = rowsOf(value)
  if (rows === undefined) {
    throw new ModelDiscoveryError(
      'The extractor must return a model list: an array, or an object with a "data" or "models" array/map.',
      'model-list',
    )
  }
  const models = []
  const seen = new Set()
  for (const raw of rows) {
    const model = normalizeRecord(raw)
    if (model === undefined || seen.has(model.id)) continue
    seen.add(model.id)
    models.push(model)
  }
  return models
}

function shorten(text, max = 300) {
  const collapsed = String(text ?? '').replace(/\s+/g, ' ').trim()
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed
}

/** Validate a script without contacting any endpoint; used before saving it. */
export function validateModelScript(script) {
  const compiled = compileScript(script, {
    baseUrl: 'https://example.invalid',
    apiKey: '',
    provider: '',
  })
  buildRequest(compiled, { baseUrl: 'https://example.invalid', secrets: [] })
  return true
}

/**
 * Run one provider's model-list script end to end.
 *
 * @param {object} options
 * @param {string} options.script - request/extractor script.
 * @param {string} [options.baseUrl] - provider base URL used by `{{baseUrl}}`.
 * @param {string} [options.apiKey] - provider credential used by `{{apiKey}}`.
 * @param {string} [options.provider] - provider route id used by `{{provider}}`.
 * @param {number} [options.timeoutMs] - HTTP timeout in milliseconds.
 * @param {AbortSignal} [options.signal] - caller cancellation.
 * @param {Record<string, string>} [options.defaultHeaders] - provider-level headers.
 * @param {typeof fetch} [options.fetchImpl] - fetch implementation for tests.
 */
export async function runModelDiscovery(options) {
  const {
    script,
    baseUrl,
    apiKey,
    provider,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    defaultHeaders,
    fetchImpl = globalThis.fetch,
    maxBytes = MAX_RESPONSE_BYTES,
    scriptTimeoutMs = SCRIPT_TIMEOUT_MS,
  } = options
  if (typeof fetchImpl !== 'function') {
    throw new ModelDiscoveryError('No fetch implementation is available in this Host.', 'network')
  }
  const normalizedBase = normalizeBaseUrl(baseUrl)
  const compiled = compileScript(script, {
    baseUrl: normalizedBase,
    apiKey: apiKey ?? '',
    provider: provider ?? '',
  }, { timeoutMs: scriptTimeoutMs, secrets: [apiKey] })
  const secrets = collectSecrets(apiKey, defaultHeaders, compiled.request?.headers)
  const request = buildRequest(compiled, {
    baseUrl: normalizedBase,
    defaultHeaders,
    secrets,
  })
  const safeUrl = redact(request.url, secrets)
  if (signal?.aborted) {
    throw new ModelDiscoveryError('The model-list request was aborted by the caller.', 'network')
  }
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('model-list request timeout')), limit)
  const startedAt = Date.now()
  let response
  let text
  try {
    try {
      response = await fetchImpl(request.url, {
        method: request.method,
        headers: request.headers,
        ...request.body === undefined ? {} : { body: request.body },
        signal: controller.signal,
        redirect: 'follow',
      })
    } catch (error) {
      if (signal?.aborted) {
        throw new ModelDiscoveryError('The model-list request was aborted by the caller.', 'network')
      }
      if (controller.signal.aborted) {
        throw new ModelDiscoveryError(`The model-list request timed out after ${limit} ms.`, 'network')
      }
      throw new ModelDiscoveryError(
        `Could not reach ${safeUrl}: ${redact(error instanceof Error ? error.message : String(error), secrets)}`,
        'network',
        { cause: error },
      )
    }
    if (!response.ok) {
      let snippet = ''
      try {
        snippet = shorten(redact(await readBoundedText(response, safeUrl, maxBytes, secrets), secrets))
      } catch {
        /* the status is the useful part when the error body cannot be read */
      }
      throw new ModelDiscoveryError(
        `${safeUrl} answered ${response.status}${response.status === 401 || response.status === 403 ? '; check the provider API key' : ''}${snippet === '' ? '' : `: ${snippet}`}`,
        'response',
      )
    }
    try {
      text = await readBoundedText(response, safeUrl, maxBytes, secrets)
    } catch (error) {
      if (signal?.aborted) {
        throw new ModelDiscoveryError('The model-list request was aborted by the caller.', 'network')
      }
      if (controller.signal.aborted) {
        throw new ModelDiscoveryError(`The model-list request timed out after ${limit} ms.`, 'network')
      }
      throw error
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
  const rawText = redact(text, secrets)
  const meta = {
    url: safeUrl,
    status: response.status,
    durationMs: Date.now() - startedAt,
    raw: rawText,
  }
  const attachMeta = (error) => {
    if (error !== null && typeof error === 'object') error.meta = meta
    return error
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw attachMeta(new ModelDiscoveryError(
      `${safeUrl} did not answer with JSON: ${shorten(rawText, 200)}`,
      'response',
      { cause: error },
    ))
  }
  let extracted
  try {
    extracted = await compiled.extract(parsed)
  } catch (error) {
    throw attachMeta(error instanceof ModelDiscoveryError
      ? error
      : new ModelDiscoveryError(
        `The extractor failed: ${redact(error instanceof Error ? error.message : String(error), secrets)}`,
        'extract',
        { cause: error },
      ))
  }
  let models
  try {
    models = normalizeModelList(extracted)
  } catch (error) {
    throw attachMeta(error)
  }
  return { models, meta }
}
