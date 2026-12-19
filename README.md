# dsh-provider-model-list

[English](README.en.md) | 简体中文

为 DeepSeek Harness（DSH）中的每个模型供应商配置模型列表的请求地址、请求参数和字段提取脚本。配置后，模型页的 **获取可用模型** 会使用该供应商对应的脚本。

如果某个接口返回的模型列表不符合 DSH 内置的 OpenAI/Anthropic/Gemini 形状，例如返回自定义 JSON 对象，或带有自定义字段名的顶层数组，就可以使用本插件。

## 环境要求

- DSH `^0.3.0-rc.2`
- 通过 `llm-pi-ai` 配置的供应商路由（即模型页中的常规供应商，包括手动声明的自定义路由）

## 安装

在 DSH Web 界面中：**插件 → 添加插件**，然后选择本目录。

从 npm 安装（推荐）：

```sh
dsh plugin --profile web add dsh-provider-model-list
```

从 GitHub 安装：

```sh
dsh plugin --profile web add github:Tandre-Z/dsh-provider-model-list
```

桌面版请把 `--profile web` 换成 `--profile desktop`。

Host 半注册模型列表包装器以及 `/api/provider-model-list/` 下的三个路由；Client 半添加一个设置页面。

## 使用

1. 打开 **设置 → 供应商模型列表**。页面会为当前配置中的每个供应商显示一行，并显示脚本状态和 API Key 状态。
2. 点击某个供应商的 **编辑**。
3. 载入模板，或粘贴自己的脚本。
4. 点击 **测试**。结果会显示解析后的模型和完整的脱敏原始响应；原始响应带有 **复制** 按钮，extractor 执行失败时也会保留。
5. 点击 **保存**。
6. 打开 **设置 → 模型**，在该供应商上点击 **获取可用模型**。候选列表会显示脚本返回的结果。

内置的通用模板可以读取顶层数组、`data` 数组、`models` 数组或 `models` 字典。如果供应商使用其他字段名，可以在 extractor 中自行映射；**测试**返回的原始响应可用于对照真实字段。

如果供应商指向本地代理或桥接服务，而该代理不提供模型列表接口，请在脚本的 `request.url` 中使用绝对地址。

### 示例：映射自定义返回结构

如果接口返回 `{ "items": [{ "key": "alpha", "label": "Alpha", "context": 4096 }] }`，可以用 extractor 将字段映射为 DSH 认识的名称：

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

建议先点击 **测试** 查看真实响应和解析结果，再保存脚本。

## 脚本格式

脚本是一段 JavaScript 表达式，求值后得到一个包含 `request` 和 `extractor` 的对象：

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

| 字段 | 说明 |
|---|---|
| `url` | 绝对地址，或相对供应商基础地址解析的路径。在 JavaScript 字符串字面量中使用 `{{baseUrl}}`。 |
| `method` | HTTP 方法，默认 `GET`。`GET` 和 `HEAD` 不允许设置 `request.body`。 |
| `headers` | 请求头字典，值为字符串。这里设置的请求头会覆盖 pi-ai profile 中供应商级别的 `headers`。 |
| `body` | 可选字符串，或会以 JSON 发送的对象（自动带 `Content-Type: application/json`）。 |

占位符在字符串字面量内替换。可用 `{{baseUrl}}`、`{{apiKey}}` 或 `{{provider}}`；替换值会按 JavaScript 字符串转义，因此 API Key 中的引号或反斜杠不会破坏脚本。API Key 来自模型页当前填写的密钥（当模型列表请求携带它时），否则来自供应商的 `apiKeyEnv`，通过 DSH 凭据存储解析。插件配置中不需要写入明文密钥。

pi-ai profile 中供应商级别的 `headers` 会作为默认值合并，和内置行为一致；脚本可以覆盖它们。

### `extractor`

`extractor(response)` 接收解析后的 JSON 响应体。它可以返回：

- 模型数组（`["model-id"]` 或模型对象数组）；或
- 带有 `data` 数组、`models` 数组或 `models` 字典的对象。

没有 `id` 的条目会被跳过；重复的 id 只保留第一次出现的那条。归一化后的字段为 `id`、`name`、`contextWindow`、`maxTokens` 和 `inputModalities`；插件识别这些名称以及常见别名，例如 `context_length`、`max_output_tokens`、`input`、`input_modalities`、`architecture.input_modalities`。

extractor 带超时运行，不能导入 Node 模块。它只能收到响应数据，无法访问凭据或会话。

### 原始响应

**测试** 结果会保留完整响应体（API Key 和敏感请求头的值已脱敏）。当响应体不是合法 JSON，或 extractor 抛出异常时，原始响应仍会返回，便于查看和复制。

## 内置模板

- **OpenAI 兼容 / 通用** —— 使用 Bearer 认证请求 `GET {{baseUrl}}/models`；读取顶层数组、`data` 数组、`models` 数组或 `models` 字典。

插件请求的地址完全由 `request.url` 决定；路径、方法、请求头和请求体都由脚本控制。

## 故障排查

- **测试返回 404 或非预期页面** —— 检查 `request.url` 是否为完整的模型列表地址，或确认相对路径是否正确拼接到供应商基础地址。
- **测试返回 401 或 403** —— 检查 DSH 中是否为该供应商引用的 API Key 配置了凭据，或在脚本中补上接口要求的认证请求头。
- **测试运行但返回零个模型** —— extractor 必须返回数组，或包含 `data` / `models` 数组或字典的对象。展开原始响应确认实际字段名。
- **extractor 抛出异常** —— 展开并复制原始响应；即使解析失败它也会保留，可直接根据载荷修正映射。

## 集成方式

Host 半包装 `llm.discoverModels`。如果某次模型列表请求对应的供应商配置了脚本，包装器就自行返回该请求的结果；否则原样交给内置实现。对于 pi-ai 内置目录中已有的供应商 id，显式配置的脚本也会优先，因为脚本代表用户明确选择。

只有模型列表发现会受影响。推理请求、模型选择、计费和用量统计仍使用 DSH 的正常路径。

脚本保存在本插件在 profile patch 中自己的配置行里：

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

将 `enabled` 设为 `false` 会停用模型列表包装器，但设置页仍可编辑和测试脚本。移除某个供应商的脚本后，该供应商会重新使用内置行为。

## 安全说明

`request` 部分只描述请求，但 extractor 是在 Host 上执行的 JavaScript。保存脚本时会校验并执行它，点击 **测试** 也会执行。它在带超时的全新 V8 上下文中运行，但这不是严格的安全沙箱，恶意脚本可以逃逸。因此，脚本拥有与插件相同的权限。只保存你信任的脚本；保存共享模板前请先审阅。设置页也会显示这一安全提醒。

Host 按每次模型列表请求解析凭据，不会把 API Key 写入插件配置，并会在错误信息和测试原始响应中脱敏 API Key。

## 限制

- 供应商必须已经存在于 DSH 配置中，才能解析其配置行、基础地址和凭据。可以在 profile patch 中为尚未配置的供应商 id 保存脚本，但测试时需要绝对地址和对应凭据。
- **获取可用模型** 只有在请求经过 `llm.discoverModels` 时才会使用脚本；从不调用模型发现的供应商界面不会被拦截。
- extractor 只能收到解析后的 JSON；纯文本列表需要修改脚本才能处理。

## 开发

没有运行时依赖。使用 DSH 自带的 Node 可执行文件（或任意 Node 20+）运行测试：

```sh
node --test test/core.test.mjs test/host.test.mjs
node --check index.js
node --check client.js
```

测试覆盖顶层数组、常见响应结构、字段别名归一化、占位符转义、供应商请求头合并、脱敏、失败时保留原始响应、取消处理以及脚本校验。

`test` 目录随仓库提供给贡献者和后续修改使用，运行时不会加载；普通用户不需要安装或运行测试。

## 许可证

MIT
