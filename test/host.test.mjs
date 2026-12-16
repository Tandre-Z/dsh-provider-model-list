import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { apply } from '../index.js'

const TEST_SCRIPT = `({
  request: {
    url: "{{baseUrl}}/models",
    method: "GET",
    headers: { "Authorization": "Bearer {{apiKey}}" }
  },
  extractor: function (response) { return response.data }
})`

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json' },
  })
}

function createRes() {
  return {
    statusCode: null,
    body: '',
    writeHead(status) {
      this.statusCode = status
    },
    end(text) {
      this.body = text
    },
  }
}

function createHarness({ enabled = true, scripts = { gateway: TEST_SCRIPT } } = {}) {
  const routes = new Map()
  const originalCalls = []
  const pluginRow = { id: 'custom-model-discovery' }
  const pluginConfig = {
    enabled,
    timeoutMs: 5000,
    scripts: { ...scripts },
  }
  const originalDiscovery = async (...args) => {
    originalCalls.push(args)
    return [{ id: 'builtin' }]
  }
  const llm = {
    discoverModels: originalDiscovery,
    listConfigurableProviders: () => [],
  }
  const credentials = {
    resolve: async ref => (ref === 'GATEWAY_API_KEY' ? { value: 'sk-stored' } : undefined),
    describe: async ref => ({ configured: ref === 'GATEWAY_API_KEY' }),
  }
  const configEditor = {
    configuration: () => [{
      inherited: {
        providers: {
          gateway: {
            displayName: 'Gateway',
            baseURL: 'https://gateway.example/v1',
            apiKeyEnv: 'GATEWAY_API_KEY',
            models: [{ id: 'placeholder' }],
          },
          other: {
            baseURL: 'https://other.example/v1',
            models: [{ id: 'other-model' }],
          },
        },
      },
      override: {},
    }],
    edit: async (_entry, change) => {
      Object.assign(pluginConfig, change({ ...pluginConfig }))
    },
  }
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const ctx = {
    get(name) {
      if (name === 'configEditor') return configEditor
      if (name === 'credentials') return credentials
      if (name === 'llm') return llm
      return undefined
    },
    inject(names, callback) {
      const scoped = {
        effect(fn) {
          fn()
        },
      }
      for (const name of names) {
        scoped[name] = name === 'llm' ? llm : name === 'webServer' ? webServer : undefined
      }
      callback(scoped)
    },
    fiber: { entry: pluginRow },
  }
  apply(ctx, pluginConfig)
  return { routes, llm, originalDiscovery, originalCalls, pluginConfig }
}

async function callRoute(route, { method, payload }) {
  const req = method === 'POST'
    ? Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { method, url: route.path })
    : { method, url: route.path }
  const res = createRes()
  await route.handler(req, res)
  return { status: res.statusCode, body: res.body === '' ? undefined : JSON.parse(res.body) }
}

test('a scripted provider uses the script and an unscripted one keeps the built-in discovery', async () => {
  const harness = createHarness()
  const seen = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init })
    return jsonResponse({ data: [{ id: 'one', name: 'One' }] })
  }
  try {
    const models = await harness.llm.discoverModels('llm-pi-ai', {
      provider: 'gateway',
      baseURL: 'https://gateway.example/v1',
      apiKey: 'sk-typed',
    })
    assert.deepEqual(models, [{ id: 'one', name: 'One' }])
    assert.equal(seen[0].url, 'https://gateway.example/v1/models')
    assert.equal(seen[0].init.headers.Authorization, 'Bearer sk-typed')

    const storedKeyModels = await harness.llm.discoverModels('llm-pi-ai', { provider: 'gateway' })
    assert.deepEqual(storedKeyModels, [{ id: 'one', name: 'One' }])
    assert.equal(seen[1].url, 'https://gateway.example/v1/models')
    assert.equal(seen[1].init.headers.Authorization, 'Bearer sk-stored')

    const builtIn = await harness.llm.discoverModels('llm-pi-ai', { provider: 'other' })
    assert.deepEqual(builtIn, [{ id: 'builtin' }])
    assert.equal(harness.originalCalls.length, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('disabling the plugin leaves the built-in discovery method untouched', () => {
  const harness = createHarness({ enabled: false, scripts: {} })
  assert.equal(harness.llm.discoverModels, harness.originalDiscovery)
})

test('the state route lists providers, key state and scripts', async () => {
  const harness = createHarness()
  const result = await callRoute(harness.routes.get('/api/provider-model-list/state'), { method: 'GET' })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.scripts.gateway, TEST_SCRIPT)
  const gateway = result.body.providers.find(provider => provider.id === 'gateway')
  assert.equal(gateway.baseURL, 'https://gateway.example/v1')
  assert.equal(gateway.keyConfigured, true)
  assert.equal(gateway.hasScript, true)
  assert.ok(Array.isArray(result.body.presets))
  assert.ok(result.body.presets.some(preset => preset.id === 'openai'))
})

test('the test route runs the draft script and returns parsed models', async () => {
  const harness = createHarness({ scripts: {} })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse({ data: [{ id: 'foo', name: 'Foo' }] })
  try {
    const result = await callRoute(harness.routes.get('/api/provider-model-list/test'), {
      method: 'POST',
      payload: { provider: 'gateway', script: TEST_SCRIPT },
    })
    assert.equal(result.status, 200)
    assert.deepEqual(result.body.models, [{ id: 'foo', name: 'Foo' }])
    assert.equal(result.body.meta.status, 200)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('the test route returns raw data when extraction fails', async () => {
  const harness = createHarness({ scripts: {} })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse({ data: [{ id: 'foo', name: 'Foo' }] })
  try {
    const result = await callRoute(harness.routes.get('/api/provider-model-list/test'), {
      method: 'POST',
      payload: {
        provider: 'gateway',
        script: `({
          request: { url: "{{baseUrl}}/models", method: "GET" },
          extractor: function () { throw new Error("bad shape") }
        })`,
      },
    })
    assert.equal(result.status, 400)
    assert.equal(result.body.ok, false)
    assert.equal(result.body.stage, 'extract')
    assert.equal(result.body.meta.status, 200)
    assert.match(result.body.meta.raw, /"id":"foo"/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('the save route persists a valid script and the remove route drops it', async () => {
  const harness = createHarness({ scripts: {} })
  const saveRoute = harness.routes.get('/api/provider-model-list/save')
  const saved = await callRoute(saveRoute, {
    method: 'POST',
    payload: { provider: 'gateway', script: TEST_SCRIPT },
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(harness.pluginConfig.scripts.gateway, TEST_SCRIPT)

  const removed = await callRoute(saveRoute, {
    method: 'POST',
    payload: { provider: 'gateway', script: null },
  })
  assert.equal(removed.status, 200)
  assert.equal(removed.body.ok, true)
  assert.equal(Object.prototype.hasOwnProperty.call(harness.pluginConfig.scripts, 'gateway'), false)
})

test('the save route refuses an unparseable script without touching the configuration', async () => {
  const harness = createHarness({ scripts: {} })
  const saved = await callRoute(harness.routes.get('/api/provider-model-list/save'), {
    method: 'POST',
    payload: { provider: 'gateway', script: 'not a script' },
  })
  assert.equal(saved.status, 400)
  assert.equal(saved.body.ok, false)
  assert.equal(saved.body.stage, 'script')
  assert.deepEqual(harness.pluginConfig.scripts, {})
})

test('the test route reports an upstream failure with its stage', async () => {
  const harness = createHarness({ scripts: {} })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => jsonResponse({ error: 'denied' }, { status: 401 })
  try {
    const result = await callRoute(harness.routes.get('/api/provider-model-list/test'), {
      method: 'POST',
      payload: { provider: 'gateway', script: TEST_SCRIPT },
    })
    assert.equal(result.status, 502)
    assert.equal(result.body.ok, false)
    assert.equal(result.body.stage, 'response')
    assert.match(result.body.error, /401/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
