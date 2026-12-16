import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ModelDiscoveryError,
  normalizeModelList,
  runModelDiscovery,
  validateModelScript,
} from '../lib/core.js'
import { PRESETS } from '../lib/presets.js'

const preset = id => PRESETS.find(item => item.id === id).script

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json' },
  })
}

test('a custom extractor can filter and map provider fields', async () => {
  const response = [
    { id: 'one', name: 'One', active: true, context_window: 128000, max_output_tokens: 8192 },
    { id: 'two', name: 'Two', active: false, context_window: 64000, max_output_tokens: 0 },
    { id: 'three', name: 'Three', active: true, context_window: 32000, max_output_tokens: 4096 },
  ]
  const result = await runModelDiscovery({
    script: `({
      request: { url: "{{baseUrl}}/models", method: "GET" },
      extractor: function (response) {
        return response
          .filter(function (model) { return model.active; })
          .map(function (model) {
            return {
              id: model.id,
              name: model.name,
              contextWindow: model.context_window,
              maxTokens: model.max_output_tokens
            };
          });
      }
    })`,
    baseUrl: 'https://gateway.example/v1/',
    apiKey: 'sk-test',
    provider: 'gateway',
    fetchImpl: async () => jsonResponse(response),
  })
  assert.deepEqual(result.models, [
    { id: 'one', name: 'One', contextWindow: 128000, maxTokens: 8192 },
    { id: 'three', name: 'Three', contextWindow: 32000, maxTokens: 4096 },
  ])
  assert.match(result.meta.url, /\/v1\/models$/)
})

test('the generic preset accepts common listing envelopes', async () => {
  const shapes = [
    { data: [{ id: 'one', name: 'One', context_window: 1000, max_tokens: 100 }] },
    { models: [{ id: 'one', name: 'One', context_length: 1000, max_output_tokens: 100 }] },
    { models: { one: { name: 'One', limit: { context: 1000, output: 100 } } } },
    [{ id: 'one', name: 'One', contextWindow: 1000, maxTokens: 100 }],
  ]
  for (const body of shapes) {
    const result = await runModelDiscovery({
      script: preset('openai'),
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'sk-test',
      provider: 'relay',
      fetchImpl: async () => jsonResponse(body),
    })
    assert.equal(result.models.length, 1)
    assert.equal(result.models[0].id, 'one')
    assert.equal(result.models[0].contextWindow, 1000)
    assert.equal(result.models[0].maxTokens, 100)
  }
})

test('normalizeModelList keeps the first duplicate and skips malformed rows', () => {
  const models = normalizeModelList([
    'first',
    { id: 'first', name: 'Later duplicate' },
    { id: 'second', context_window: '2048', input_modalities: ['text', 'image/png'] },
    { name: 'missing id' },
    null,
  ])
  assert.deepEqual(models, [
    { id: 'first', name: 'first' },
    { id: 'second', name: 'second', contextWindow: 2048, inputModalities: ['text', 'image'] },
  ])
})

test('normalizeModelList rejects a value that is not a model list', () => {
  assert.throws(() => normalizeModelList({ result: [] }), ModelDiscoveryError)
  assert.throws(() => normalizeModelList(null), ModelDiscoveryError)
})

test('placeholders are escaped for script strings and provider headers are merged', async () => {
  const apiKey = 'sk-"quoted"\\slash\'single$dollar'
  let seen
  const script = `({
    request: {
      url: "{{baseUrl}}/models",
      method: "POST",
      headers: { "x-script": "{{apiKey}}", "x-replace": "script" },
      body: { provider: "{{provider}}" }
    },
    extractor: function (response) { return response.data }
  })`
  const result = await runModelDiscovery({
    script,
    baseUrl: 'https://gateway.example/v1',
    apiKey,
    provider: 'gateway',
    defaultHeaders: { 'X-Provider': 'yes', 'X-Replace': 'provider' },
    fetchImpl: async (url, init) => {
      seen = { url, init }
      return jsonResponse({ data: [{ id: 'one' }] })
    },
  })
  assert.equal(seen.url, 'https://gateway.example/v1/models')
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.headers['x-script'], apiKey)
  assert.equal(seen.init.headers['X-Provider'], 'yes')
  assert.equal(seen.init.headers['x-replace'], 'script')
  assert.equal(seen.init.headers.Accept, 'application/json')
  assert.equal(seen.init.headers['Content-Type'], 'application/json')
  assert.equal(seen.init.body, JSON.stringify({ provider: 'gateway' }))
  assert.equal(result.models[0].id, 'one')
})

test('a response body containing the API key is redacted in errors and previews', async () => {
  const apiKey = 'sk-very-secret-token'
  await assert.rejects(
    () => runModelDiscovery({
      script: `({
        request: { url: "{{baseUrl}}/models", method: "GET", headers: { Authorization: "Bearer {{apiKey}}" } },
        extractor: function (response) { return response }
      })`,
      baseUrl: 'https://gateway.example/v1',
      apiKey,
      fetchImpl: async () => jsonResponse({ error: `bad ${apiKey}` }, { status: 401 }),
    }),
    error => {
      assert.ok(error instanceof ModelDiscoveryError)
      assert.equal(error.stage, 'response')
      assert.match(error.message, /401/)
      assert.ok(!error.message.includes(apiKey))
      return true
    },
  )

  const result = await runModelDiscovery({
    script: `({
      request: { url: "{{baseUrl}}/models", method: "GET" },
      extractor: function (response) { return response.data }
    })`,
    baseUrl: 'https://gateway.example/v1',
    apiKey,
    fetchImpl: async () => jsonResponse({ note: apiKey, data: [{ id: 'one' }] }),
  })
  assert.ok(!result.meta.raw.includes(apiKey))
  assert.match(result.meta.raw, /\[redacted\]/)
})

test('the raw response stays available when the extractor throws', async () => {
  await assert.rejects(
    () => runModelDiscovery({
      script: `({
        request: { url: "{{baseUrl}}/models", method: "GET" },
        extractor: function () { throw new Error("bad shape") }
      })`,
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: async () => jsonResponse({ data: [{ id: 'one' }] }),
    }),
    error => {
      assert.ok(error instanceof ModelDiscoveryError)
      assert.equal(error.stage, 'extract')
      assert.ok(error.meta.raw.includes('"id":"one"'))
      return true
    },
  )
})

test('the raw response stays available when the body is not JSON', async () => {
  await assert.rejects(
    () => runModelDiscovery({
      script: preset('openai'),
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: async () => new Response('not-json-body', { status: 200 }),
    }),
    error => {
      assert.ok(error instanceof ModelDiscoveryError)
      assert.equal(error.stage, 'response')
      assert.match(error.meta.raw, /not-json-body/)
      return true
    },
  )
})

test('bad scripts fail validation before any request is sent', () => {
  assert.equal(validateModelScript(preset('openai')), true)
  assert.throws(() => validateModelScript('({ request: {} })'), /request\.url/)
  assert.throws(() => validateModelScript('({ request: { url: "{{baseUrl}}/models", method: "GET", body: {} }, extractor: function () { return [] } })'), /GET or HEAD/)
  assert.throws(() => validateModelScript('({ request: { url: "https://x/models" }, extractor: "nope" })'), /extractor/)
})

test('an extractor failure reports its stage', async () => {
  await assert.rejects(
    () => runModelDiscovery({
      script: `({
        request: { url: "{{baseUrl}}/models", method: "GET" },
        extractor: function () { throw new Error("bad shape") }
      })`,
      baseUrl: 'https://gateway.example/v1',
      fetchImpl: async () => jsonResponse({ data: [] }),
    }),
    error => {
      assert.ok(error instanceof ModelDiscoveryError)
      assert.equal(error.stage, 'extract')
      assert.match(error.message, /bad shape/)
      return true
    },
  )
})

test('an already-aborted caller signal stops before the request', async () => {
  let called = false
  await assert.rejects(
    () => runModelDiscovery({
      script: preset('openai'),
      baseUrl: 'https://gateway.example/v1',
      signal: AbortSignal.abort(),
      fetchImpl: async () => {
        called = true
        return jsonResponse({ data: [] })
      },
    }),
    /aborted by the caller/,
  )
  assert.equal(called, false)
})

test('the script may return an empty model list', async () => {
  const result = await runModelDiscovery({
    script: `({
      request: { url: "{{baseUrl}}/models" },
      extractor: function () { return [] }
    })`,
    baseUrl: 'https://gateway.example/v1',
    fetchImpl: async () => jsonResponse({ data: [] }),
  })
  assert.deepEqual(result.models, [])
})
