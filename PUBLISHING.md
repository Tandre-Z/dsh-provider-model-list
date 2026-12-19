# Publishing checklist

Repository: <https://github.com/Tandre-Z/dsh-provider-model-list> (public).

The package declares both required manifest halves:

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": { "platform": "web", "immediately": true }
}
```

## 1. Repository setup

Add the repository topic:

```text
dsh-plugin
```

`package.json` already carries `repository`, `homepage`, `bugs` and `author`, and
the README install command names this repository. If the repository is moved or
renamed, update those fields.

## 2. Verify an install from GitHub

Prefer a throwaway profile so the plugin under test does not share state with
your daily profile:

```sh
dsh plugin --profile test add github:Tandre-Z/dsh-provider-model-list
```

Open **Settings → Provider model list**, press **Edit** on a provider, load the
generic template, press **Test** (and use the raw response **Copy** button), then
press **Save**. Finally use **Settings → Models → Get available models** on that
provider.

## 3. List on awesome-dsh-plugin

The repository must be at least one day old. The list lives in
`data/plugins/`, one YAML file per plugin; do not edit the generated READMEs.
Open a PR that adds:

```text
data/plugins/Tandre-Z__dsh-provider-model-list.yml
```

```yaml
url: https://github.com/Tandre-Z/dsh-provider-model-list
name: Tandre-Z/dsh-provider-model-list
category: model
description:
  en: "Configure a model-list request and extraction script for each provider in DeepSeek Harness."
  zh: "为 DeepSeek Harness 的每个模型供应商配置模型列表请求与提取脚本。"
```

The description has `: ` and is therefore quoted. The rules also ask for the
`dsh-plugin` topic and real working code; both are satisfied here.

## 4. npm and other indexes

The package is published on npm as `dsh-provider-model-list`; see `package.json`
for the current version. The awesome-dsh-plugin catalog resolves the npm package
automatically from its `repository` field — no catalog entry field or separate PR
is needed for a release. Keep `repository` pointing at the public GitHub
repository.

Other community indexes largely auto-discover public repositories carrying the
`dsh-plugin` topic (for example `dshhub.dev` and `dshplugin.online`). Each may
have its own submit form; the repository, topic, README install command, license
and a working bundle are the common inputs.

## Screenshots

Screenshots are optional. If added, put 1–8 images in the repository and list
their relative paths in a `screenshots.json` beside `package.json`.
