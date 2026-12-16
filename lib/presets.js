/** Built-in model-list scripts. Kept on the Host so the tests and the UI share one copy. */

export const PRESETS = [
  {
    id: 'openai',
    script: `({
  request: {
    url: "{{baseUrl}}/models",
    method: "GET",
    headers: {
      "Authorization": "Bearer {{apiKey}}",
      "Accept": "application/json"
    }
  },
  extractor: function (response) {
    if (Array.isArray(response)) return response;
    if (response && Array.isArray(response.data)) return response.data;
    if (response && Array.isArray(response.models)) return response.models;
    if (response && response.models && typeof response.models === "object") {
      return Object.keys(response.models).map(function (key) {
        var entry = response.models[key] || {};
        return Object.assign({}, entry, { id: key });
      });
    }
    throw new Error("Unrecognized model list response");
  }
})`,
  },
]
