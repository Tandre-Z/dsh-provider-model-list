# dsh-provider-model-list

English | [简体中文](README.md)

Configure a model-list URL, request and field-extraction script for each model
provider in DeepSeek Harness (DSH). The Models page's **Get available models**
action then uses that provider's script.

This is for endpoints whose model listing does not match the built-in
OpenAI/Anthropic/Gemini shapes — for example a gateway that returns a custom
JSON object or a top-level array with its own field names.

## Requirements

- DSH `^0.3.0-rc.2`
- Provider routes configured through `llm-pi-ai` (the regular Models page
  providers, including hand-declared custom routes)

## Install

In the DSH Web GUI: **Plugins → Add plugin**, then choose this directory.

From npm (recommended):

```sh
dsh plugin --profile web add dsh-provider-model-list
```

From the public repository:

```sh
dsh plugin --profile web add github:Tandre-Z/dsh-provider-model-list
```

For the desktop app, use `--profile desktop` instead.

The Host half registers the model-list wrapper and three routes under
`/api/provider-model-list/`. The Client half adds a settings section.

## Use

1. Open **Settings → Provider model list**. The page shows one row for each
   provider in the current configuration, with its script status and API key
   status.
2. Press **Edit** on a provider.
3. Load a template or paste your own script.
4. Press **Test**. The result shows the parsed models and the full redacted raw
   response; the raw response has a **Copy** button and is also shown when the
   extractor fails.
5. Press **Save**.
6. Open **Settings → Models** and press **Get available models** on that
   provider. The candidate picker now shows what your script returned.

The generic template reads a top-level array, a `data` array, a `models` array
or a `models` map. A provider that uses other field names can map them in its
extractor; the **Test** raw response shows the actual payload for reference.

If a provider points at a local proxy or bridge, use an absolute URL in the
script's `request.url` when the proxy does not serve a model-list endpoint.

### Example: map a custom response

If an endpoint returns a shape with its own field names, for example
`{ "items": [{ "key": "alpha", "label": "Alpha", "context": 4096 }] }`, the
extractor can map them to the fields DSH understands:

```js
extractor: function (response) {
  return response.items.map(function (model) {
    return {
      id: model.key,
      name: model.label,
      contextWindow: model.context
    };
  });
}
```

Use the **Test** button to inspect the real response and the parsed result before
saving the script.

## Script format

The script is a JavaScript expression that evaluates to an object with
`request` and `extractor`:

```js
({
  request: {
    url: "{{baseUrl}}/models",
    method: "GET",
    headers: {
      "Authorization": "Bearer {{apiKey}}",
      "Accept": "application/json"
    }
  },
  extractor: function (response) {
    return response.data.map(function (model) {
      return {
        id: model.id,
        name: model.name,
        contextWindow: model.context_window,
        maxTokens: model.max_output_tokens
      };
    });
  }
})
```

### `request`

| Field | Meaning |
|---|---|
| `url` | Absolute URL, or a path resolved against the provider's base URL. Use `{{baseUrl}}` inside a JavaScript string literal. |
| `method` | HTTP method; defaults to `GET`. `request.body` is rejected for `GET` and `HEAD`. |
| `headers` | Header map. Values are strings. Headers set here override provider-level `headers` from the pi-ai profile. |
| `body` | Optional string, or an object that is sent as JSON with `Content-Type: application/json`. |

Placeholders are replaced inside string literals. Use `{{baseUrl}}`,
`{{apiKey}}` or `{{provider}}`; values are escaped for a JavaScript string, so
quotes and backslashes in a key cannot break the script. The API key comes from
the key typed into the Models page (when the model-list request carries one) and
otherwise from the provider's `apiKeyEnv` through DSH's credential store. A
literal secret never needs to be written into the plugin config.

Provider-level `headers` from the pi-ai profile are merged as defaults, matching
the built-in behavior. The script can overwrite them.

### `extractor`

`extractor(response)` receives the parsed JSON body. It may return:

- an array of models (`["model-id"]` or model objects); or
- an object with a `data` array, a `models` array, or a `models` map.

Entries without an `id` are skipped and duplicate ids keep their first
occurrence. The normalized fields are `id`, `name`, `contextWindow`, `maxTokens`
and `inputModalities`; the plugin recognizes those names plus common aliases
such as `context_length`, `max_output_tokens`, `input`, `input_modalities` and
`architecture.input_modalities`.

The extractor runs with a timeout and cannot import Node modules. It receives
only the response data; it has no access to credentials or the session.

### Raw response

The **Test** result keeps the full response body (with the API key and sensitive
request-header values redacted). When the body cannot be parsed as JSON, or the
extractor throws, the raw response is still returned so the payload can be
inspected and copied.

## Built-in templates

- **OpenAI-compatible / generic** — `GET {{baseUrl}}/models` with bearer auth;
  reads a top-level array, `data` array, `models` array or `models` map.

The plugin sends a `GET /models`-style request to whatever `request.url`
resolves to. Changing the path, method, headers or body is entirely controlled
by the script.

## Troubleshooting

- **Test returns 404 or an unexpected page** — check that `request.url` is the
  complete listing URL, or that a relative path is resolved against the
  provider's base URL.
- **Test returns 401 or 403** — verify that the provider's referenced API key is
  configured in DSH, or put the required authentication header in the script.
- **Test runs but returns zero models** — the extractor must return an array, or
  an object with a `data` or `models` array/map. Expand the raw response to see
  the actual field names.
- **The extractor throws** — expand and copy the raw response; it is returned
  even when parsing fails, so the mapping can be corrected directly from the
  payload.

## How it integrates

The Host half wraps `llm.discoverModels`. When a script exists for the provider
in a model-list request, the wrapper answers that request itself; otherwise it
delegates to the original built-in behavior unchanged. A configured script also
wins for provider ids that have a built-in pi-ai catalog, because an explicit
script is treated as the user's choice.

Only model-list discovery is affected. Inference requests, model selection,
pricing, and usage accounting keep using the normal DSH paths.

Scripts are stored in this plugin's own row in the profile patch:

```yaml
- id: custom-model-discovery
  name: 'dsh-provider-model-list'
  config:
    enabled: true
    timeoutMs: 20000
    scripts:
      gateway: >-
        ({ request: { url: "{{baseUrl}}/models", method: "GET",
                      headers: { "Authorization": "Bearer {{apiKey}}" } },
           extractor: function (response) {
             return response.data.map(function (m) {
               return { id: m.id, name: m.name, contextWindow: m.context_window, maxTokens: m.max_output_tokens };
             });
           } })
```

Set `enabled: false` to stop the model-list wrapper while keeping the settings
page available for editing and testing scripts. Removing a script makes that
provider use the built-in behavior again.

## Security

The `request` half is declarative, but the extractor is JavaScript evaluated on
the Host. Saving validates (and therefore evaluates) the script, and **Test**
runs it. It runs in a fresh V8 context with a timeout; that is **not** a hard
security sandbox, and a malicious script can escape it. Scripts therefore run
with the same permissions as this plugin. Only save scripts you trust, and
review shared templates before saving them. The settings page states this
restriction as well.

The Host resolves credentials per model-list request, never writes API keys into
the plugin configuration, and redacts the API key from error messages and the
test raw response.

## Limitations

- A provider must already exist in the DSH configuration for its provider row,
  base URL and credential to be resolved. A script for an unconfigured provider
  id can be saved in the profile patch, but testing it needs an absolute URL and
  its own credentials.
- **Get available models** uses the script only when the request goes through
  `llm.discoverModels`. A provider surface that never calls model discovery is
  not intercepted.
- The extractor receives parsed JSON only; a plain-text listing cannot be
  consumed without changing the script.

## Development

No runtime dependencies. Run the tests with the Node executable bundled with
DSH (or any Node 20+):

```sh
node --test test/core.test.mjs test/host.test.mjs
node --check index.js
node --check client.js
```

The tests cover top-level arrays, generic envelopes, alias normalization,
placeholder escaping, provider header merging, redaction, raw-response capture
on failures, abort handling and script validation.

The test directory is included in the repository for contributors and future
changes. It is not loaded at runtime; the package's published file list does not
require end users to install or run tests.

## License

MIT
