/**
 * Client half of dsh-provider-model-list: a Settings section with one row per
 * configured model provider and an inline editor for that provider's script.
 */
window.__ModuleLoader__.load({
  id: 'dsh-provider-model-list',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React
    const NS = 'provider-model-list'
    const STATE_URL = '/api/provider-model-list/state'
    const TEST_URL = '/api/provider-model-list/test'
    const SAVE_URL = '/api/provider-model-list/save'

    const el = (type, props, ...children) => h(type, props ?? {}, ...children)

    const en = {
      nav: 'Provider model list',
      title: 'Provider model list',
      intro: "Each provider in the current configuration has its own model-list request and extraction script. Open a provider to edit and test its script; the Models page's Get available models action then uses it.",
      loading: 'Loading provider configuration…',
      loadError: 'Could not load the configuration: {error}',
      retry: 'Retry',
      providerEmpty: 'No model providers were found in the current configuration. Add one in Settings → Models first.',
      providerNotConfigured: 'This provider id is not configured in DSH. The script can be saved, but testing needs an absolute URL and credentials.',
      edit: 'Edit',
      closeEditor: 'Close',
      configuredBadge: 'Script configured',
      notConfiguredBadge: 'No script',
      baseUrlLine: 'Base URL: {url}',
      baseUrlMissing: 'not found in the current provider configuration',
      credentialConfigured: 'API key {ref} is configured',
      credentialMissing: 'API key {ref} is not configured',
      credentialUnknown: 'API key {ref} could not be checked',
      credentialNone: 'No API key reference is configured for this provider',
      templateLabel: 'Load a template (replaces the editor content)',
      templatePlaceholder: 'Choose a template…',
      templateOpenAI: 'OpenAI-compatible / generic',
      scriptLabel: 'Model-list script',
      scriptHint: 'The script evaluates to an object with request and extractor. Placeholders: baseUrl, apiKey and provider.',
      scriptPlaceholder: 'Paste a script here, or load a template.',
      helpSummary: 'Script format and safety',
      helpPlaceholders: 'Placeholders are written with double braces inside string literals. For example:',
      helpReturn: 'The extractor receives the parsed JSON and returns a model array, or an object with a data or models array/map. Recognized fields are id, name, contextWindow, maxTokens and inputModalities.',
      helpSecurity: 'Testing or saving a script evaluates it on the Host with this plugin\'s permissions. Only save scripts you trust.',
      test: 'Test',
      testing: 'Testing…',
      save: 'Save',
      saving: 'Saving…',
      reset: 'Discard changes',
      remove: 'Remove script',
      removing: 'Removing…',
      removeConfirmPrompt: 'Remove the script for {provider}?',
      confirmRemove: 'Remove',
      cancel: 'Cancel',
      saved: 'Saved. The Models page now uses this script for this provider.',
      removed: 'Removed. The provider uses the built-in model-list request again.',
      unsaved: 'Unsaved changes',
      scriptRequired: 'Load or enter a script first.',
      testFailed: 'Test failed',
      testStage: 'Stage: {stage}',
      testSummary: 'Parsed {count} models · HTTP {status} · {duration} ms',
      testNoModels: 'The script ran, but returned no usable models.',
      requestUrl: 'Request URL',
      rawResponse: 'Raw response',
      rawSummary: 'Raw response ({count} characters)',
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: 'Copy failed. Select the text and copy it manually.',
      resultsTitle: 'Parsed models',
      tableId: 'ID',
      tableName: 'Name',
      tableContext: 'Context window',
      tableMaxTokens: 'Max output',
      tableInput: 'Input',
      resultsMore: 'Showing the first {shown} of {total} models.',
    }

    const zh = {
      nav: '供应商模型列表',
      title: '供应商模型列表',
      intro: '当前配置中的每个供应商各有一份模型列表请求与提取脚本。打开某个供应商即可编辑和测试；模型页的「获取可用模型」会使用这份脚本。',
      loading: '正在读取供应商配置…',
      loadError: '读取配置失败：{error}',
      retry: '重试',
      providerEmpty: '当前配置里没有找到模型供应商，请先在 设置 → 模型 中添加一个。',
      providerNotConfigured: '这个供应商 ID 还没有在 DSH 里配置。脚本可以保存，但测试时需要绝对地址和凭据。',
      edit: '编辑',
      closeEditor: '收起',
      configuredBadge: '已配置脚本',
      notConfiguredBadge: '未配置',
      baseUrlLine: '基础地址：{url}',
      baseUrlMissing: '当前供应商配置里没有找到',
      credentialConfigured: 'API Key {ref} 已配置',
      credentialMissing: 'API Key {ref} 未配置',
      credentialUnknown: '无法确认 API Key {ref} 的状态',
      credentialNone: '这个供应商没有引用 API Key',
      templateLabel: '载入模板（会覆盖编辑区内容）',
      templatePlaceholder: '选择模板…',
      templateOpenAI: 'OpenAI 兼容 / 通用',
      scriptLabel: '模型列表脚本',
      scriptHint: '脚本求值后得到含 request 与 extractor 的对象。占位符：baseUrl、apiKey、provider。',
      scriptPlaceholder: '在这里粘贴脚本，或选择一个模板。',
      helpSummary: '脚本格式与安全说明',
      helpPlaceholders: '占位符写在字符串字面量里，用双层花括号包住。例如：',
      helpReturn: 'extractor 收到解析后的 JSON，返回模型数组，或带 data / models 数组或字典的对象。识别字段：id、name、contextWindow、maxTokens、inputModalities。',
      helpSecurity: '测试或保存脚本时，它会在宿主进程里执行，权限与插件相同。只保存你信任的脚本。',
      test: '测试',
      testing: '测试中…',
      save: '保存',
      saving: '保存中…',
      reset: '撤销修改',
      remove: '移除脚本',
      removing: '移除中…',
      removeConfirmPrompt: '确定移除 {provider} 的脚本吗？',
      confirmRemove: '移除',
      cancel: '取消',
      saved: '已保存。模型页后续会为该供应商使用这个脚本。',
      removed: '已移除。该供应商恢复使用内置的模型列表请求。',
      unsaved: '有未保存的修改',
      scriptRequired: '请先载入或填写脚本。',
      testFailed: '测试失败',
      testStage: '阶段：{stage}',
      testSummary: '解析到 {count} 个模型 · HTTP {status} · {duration} ms',
      testNoModels: '脚本已运行，但没有返回可用的模型。',
      requestUrl: '请求地址',
      rawResponse: '原始响应',
      rawSummary: '原始响应（{count} 字符）',
      copy: '复制',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择文本复制。',
      resultsTitle: '解析结果',
      tableId: 'ID',
      tableName: '名称',
      tableContext: '上下文窗口',
      tableMaxTokens: '最大输出',
      tableInput: '输入',
      resultsMore: '仅显示前 {shown} 个，共 {total} 个模型。',
    }

    const CSS_TEXT = `
      .cmd-section { display: flex; flex-direction: column; gap: 16px; max-width: 960px; min-width: 0; }
      .cmd-title { margin: 0; font-size: 20px; line-height: 1.35; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .cmd-intro { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
      .cmd-list { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
      .cmd-provider-row { display: flex; align-items: center; gap: 12px; min-width: 0; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
      .cmd-provider-row.cmd-provider-open { border-color: var(--dsw-alias-brand-primary); }
      .cmd-provider-main { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
      .cmd-provider-name { min-width: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .cmd-provider-id { min-width: 0; overflow-wrap: anywhere; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .cmd-badge { flex: 0 0 auto; padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; font-size: 11px; line-height: 1.4; color: var(--dsw-alias-label-secondary); }
      .cmd-badge.cmd-badge-ok { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-state-success-primary); }
      .cmd-editor { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 16px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
      .cmd-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .cmd-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .cmd-hint { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
      .cmd-meta { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .cmd-control { box-sizing: border-box; width: 100%; font: inherit; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 8px 10px; }
      select.cmd-control { cursor: pointer; }
      .cmd-control:focus, .cmd-textarea:focus, .cmd-raw:focus, .cmd-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .cmd-textarea, .cmd-raw { box-sizing: border-box; width: 100%; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 10px; white-space: pre; overflow: auto; tab-size: 2; }
      .cmd-textarea { min-height: 280px; }
      .cmd-raw { min-height: 220px; max-height: 420px; font-size: 11px; }
      .cmd-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .cmd-spacer { flex: 1 1 auto; }
      .cmd-button { font: inherit; font-size: 12px; line-height: 1.4; padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); cursor: pointer; }
      .cmd-button:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .cmd-button:disabled { opacity: 0.5; cursor: default; }
      .cmd-button-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
      .cmd-button-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .cmd-message { font-size: 12px; line-height: 1.55; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); white-space: pre-wrap; word-break: break-word; }
      .cmd-message-success { color: var(--dsw-alias-state-success-primary); }
      .cmd-message-error { color: var(--dsw-alias-state-error-primary); }
      .cmd-message-info { color: var(--dsw-alias-label-secondary); }
      .cmd-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; margin-right: 6px; background: var(--dsw-alias-state-idle-primary); flex: 0 0 auto; }
      .cmd-dot.cmd-dot-ok { background: var(--dsw-alias-state-success-primary); }
      .cmd-dot.cmd-dot-bad { background: var(--dsw-alias-state-error-primary); }
      .cmd-raw-block { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .cmd-table-wrap { overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
      .cmd-table { border-collapse: collapse; width: 100%; font-size: 12px; }
      .cmd-table th, .cmd-table td { padding: 6px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); text-align: left; vertical-align: top; white-space: nowrap; }
      .cmd-table th { position: sticky; top: 0; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-weight: 600; }
      .cmd-table tr:last-child td { border-bottom: none; }
      .cmd-table td { color: var(--dsw-alias-label-primary); }
      .cmd-details { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      @media (max-width: 640px) {
        .cmd-provider-row { align-items: flex-start; flex-wrap: wrap; }
        .cmd-textarea { min-height: 220px; }
      }
    `

    async function requestJson(url, init) {
      const headers = { accept: 'application/json' }
      if (init?.body !== undefined) headers['content-type'] = 'application/json'
      if (init?.headers !== undefined) Object.assign(headers, init.headers)
      const response = await fetch(url, { credentials: 'same-origin', ...init, headers })
      let data
      try {
        data = await response.json()
      } catch {
        data = undefined
      }
      if (!response.ok) {
        const error = new Error(data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`)
        if (data && typeof data.stage === 'string') error.stage = data.stage
        if (data && data.meta !== undefined) error.meta = data.meta
        throw error
      }
      if (data === undefined || data === null || typeof data !== 'object') {
        throw new Error('The Host returned an invalid response.')
      }
      return data
    }

    function credentialInfoFor(provider, t) {
      if (!provider?.apiKeyEnv) return { ok: undefined, text: t('credentialNone') }
      if (provider.keyConfigured === true) {
        return { ok: true, text: t('credentialConfigured', { ref: provider.apiKeyEnv }) }
      }
      if (provider.keyConfigured === false) {
        return { ok: false, text: t('credentialMissing', { ref: provider.apiKeyEnv }) }
      }
      return { ok: undefined, text: t('credentialUnknown', { ref: provider.apiKeyEnv }) }
    }

    function RawResponse(props) {
      const { text, t } = props
      const [copied, setCopied] = useState(false)
      const [copyFailed, setCopyFailed] = useState(false)

      useEffect(() => {
        setCopied(false)
        setCopyFailed(false)
      }, [text])

      const copy = async () => {
        try {
          if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
            throw new Error('clipboard unavailable')
          }
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setCopyFailed(false)
        } catch {
          setCopied(false)
          setCopyFailed(true)
        }
      }

      return el('div', { className: 'cmd-raw-block' },
        el('div', { className: 'cmd-row' },
          el('span', { className: 'cmd-label' }, t('rawResponse')),
          el('span', { className: 'cmd-spacer' }),
          el('button', { type: 'button', className: 'cmd-button', onClick: copy }, copied ? t('copied') : t('copy')),
        ),
        copyFailed ? el('div', { className: 'cmd-hint', style: { color: 'var(--dsw-alias-state-error-primary)' } }, t('copyFailed')) : null,
        el('details', { className: 'cmd-details' },
          el('summary', null, t('rawSummary', { count: text.length })),
          el('textarea', {
            className: 'cmd-raw',
            value: text,
            readOnly: true,
            spellCheck: false,
            'aria-label': t('rawResponse'),
          }),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'provider-model-list: dictionaries')
        const t = ctx.locale.bind(NS)

        function SettingsSection() {
          const [loadKey, setLoadKey] = useState(0)
          const [phase, setPhase] = useState('loading')
          const [data, setData] = useState(null)
          const [loadError, setLoadError] = useState('')
          const [editingId, setEditingId] = useState('')
          const [drafts, setDrafts] = useState({})
          const [busy, setBusy] = useState('')
          const [message, setMessage] = useState(null)
          const [testResult, setTestResult] = useState(null)
          const [templateKey, setTemplateKey] = useState('')
          const [confirmRemove, setConfirmRemove] = useState(false)
          const [, setLocaleTick] = useState(0)

          useEffect(() => ctx.locale.subscribe(() => setLocaleTick(value => value + 1)), [])

          useEffect(() => {
            let live = true
            setPhase('loading')
            setLoadError('')
            requestJson(STATE_URL)
              .then((next) => {
                if (!live) return
                setData(next)
                setPhase('ready')
                setDrafts({ ...(next.scripts ?? {}) })
                const providers = Array.isArray(next.providers) ? next.providers : []
                setEditingId(previous => (
                  previous !== '' && providers.some(provider => provider.id === previous) ? previous : ''
                ))
                setTestResult(null)
                setMessage(null)
                setConfirmRemove(false)
                setTemplateKey('')
              })
              .catch((error) => {
                if (!live) return
                setPhase('error')
                setLoadError(String(error?.message ?? error))
              })
            return () => {
              live = false
            }
          }, [loadKey])

          const providers = Array.isArray(data?.providers) ? data.providers : []
          const isBusy = busy !== ''

          const header = el('header', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            el('h2', { className: 'cmd-title' }, t('title')),
            el('p', { className: 'cmd-intro' }, t('intro')),
          )

          const withShell = (...children) => el('div', { className: 'cmd-section' },
            el('style', null, CSS_TEXT),
            ...children,
          )

          if (phase === 'loading') {
            return withShell(header, el('div', { className: 'cmd-hint', role: 'status' }, t('loading')))
          }
          if (phase === 'error') {
            return withShell(header,
              el('div', { className: 'cmd-message cmd-message-error', role: 'alert' }, t('loadError', { error: loadError })),
              el('div', { className: 'cmd-row' },
                el('button', {
                  type: 'button',
                  className: 'cmd-button',
                  onClick: () => setLoadKey(value => value + 1),
                }, t('retry')),
              ),
            )
          }

          const helpSection = el('details', { className: 'cmd-details' },
            el('summary', null, t('helpSummary')),
            el('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 } },
              el('div', null, t('helpPlaceholders')),
              el('code', null, '{{baseUrl}}/models'),
              el('div', null, t('helpReturn')),
              el('div', null, t('helpSecurity')),
            ),
          )

          const messageBox = message === null ? null : el('div', {
            className: `cmd-message cmd-message-${message.kind}`,
            role: 'status',
          }, message.key ? t(message.key, message.params) : message.text)

          const renderTestResult = () => {
            if (testResult === null) return null
            const meta = testResult.meta ?? {}
            const rawResponse = typeof meta.raw === 'string' && meta.raw !== ''
              ? el(RawResponse, { key: 'raw', text: meta.raw, t })
              : null
            if (testResult.ok !== true) {
              return el('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                el('div', { className: 'cmd-message cmd-message-error', role: 'alert' },
                  el('div', { style: { fontWeight: 600 } }, t('testFailed')),
                  el('div', null, testResult.error),
                  testResult.stage ? el('div', { className: 'cmd-hint' }, t('testStage', { stage: testResult.stage })) : null,
                ),
                rawResponse,
              )
            }
            const models = testResult.models
            const shown = models.slice(0, 100)
            return el('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
              el('div', { className: 'cmd-message cmd-message-success', role: 'status' },
                t('testSummary', {
                  count: models.length,
                  status: meta.status ?? '—',
                  duration: meta.durationMs ?? 0,
                }),
              ),
              meta.url ? el('div', { className: 'cmd-hint', style: { wordBreak: 'break-all' } },
                `${t('requestUrl')}: ${meta.url}`,
              ) : null,
              rawResponse,
              models.length === 0 ? el('div', { className: 'cmd-hint' }, t('testNoModels')) : null,
              models.length > 0 ? el('div', { className: 'cmd-field' },
                el('div', { className: 'cmd-label' }, t('resultsTitle')),
                el('div', { className: 'cmd-table-wrap' },
                  el('table', { className: 'cmd-table' },
                    el('thead', null,
                      el('tr', null,
                        el('th', null, t('tableId')),
                        el('th', null, t('tableName')),
                        el('th', null, t('tableContext')),
                        el('th', null, t('tableMaxTokens')),
                        el('th', null, t('tableInput')),
                      ),
                    ),
                    el('tbody', null, shown.map(model => el('tr', { key: model.id },
                      el('td', null, model.id),
                      el('td', null, model.name ?? '—'),
                      el('td', null, model.contextWindow ?? '—'),
                      el('td', null, model.maxTokens ?? '—'),
                      el('td', null, Array.isArray(model.inputModalities) ? model.inputModalities.join(', ') : '—'),
                    ))),
                  ),
                ),
                models.length > shown.length
                  ? el('div', { className: 'cmd-hint' }, t('resultsMore', { shown: shown.length, total: models.length }))
                  : null,
              ) : null,
            )
          }

          const toggleEditor = (id) => {
            if (isBusy) return
            setEditingId(previous => previous === id ? '' : id)
            setTemplateKey('')
            setTestResult(null)
            setMessage(null)
            setConfirmRemove(false)
          }

          const renderEditor = (provider) => {
            const providerId = provider.id
            const savedScript = (data?.scripts ?? {})[providerId] ?? ''
            const draft = drafts[providerId] ?? savedScript
            const dirty = draft !== savedScript
            const noDraft = draft.trim() === ''
            const credential = credentialInfoFor(provider, t)

            const updateDraft = (value) => {
              setDrafts(previous => ({ ...previous, [providerId]: value }))
              setTestResult(null)
              setMessage(null)
              setConfirmRemove(false)
            }

            const chooseTemplate = (key) => {
              setTemplateKey('')
              const preset = (data?.presets ?? []).find(item => item.id === key)
              if (preset && typeof preset.script === 'string') updateDraft(preset.script)
            }

            const onTest = async () => {
              if (isBusy) return
              if (noDraft) {
                setMessage({ kind: 'error', key: 'scriptRequired' })
                return
              }
              setBusy('test')
              setMessage(null)
              setTestResult(null)
              try {
                const result = await requestJson(TEST_URL, {
                  method: 'POST',
                  body: JSON.stringify({ provider: providerId, script: draft }),
                })
                if (result.ok !== true) {
                  const error = new Error(result.error ?? t('testFailed'))
                  error.stage = result.stage
                  error.meta = result.meta
                  throw error
                }
                setTestResult({ ok: true, models: Array.isArray(result.models) ? result.models : [], meta: result.meta ?? {} })
              } catch (error) {
                setTestResult({
                  ok: false,
                  error: String(error?.message ?? error),
                  stage: error?.stage,
                  meta: error?.meta,
                })
              } finally {
                setBusy('')
              }
            }

            const onSave = async () => {
              if (isBusy || noDraft) return
              setBusy('save')
              setMessage(null)
              try {
                const result = await requestJson(SAVE_URL, {
                  method: 'POST',
                  body: JSON.stringify({ provider: providerId, script: draft }),
                })
                if (result.ok !== true) throw new Error(result.error ?? t('save'))
                setData(previous => {
                  if (previous === null) return previous
                  const scripts = { ...(previous.scripts ?? {}), [providerId]: draft }
                  const providersNext = (previous.providers ?? []).map(item => (
                    item.id === providerId ? { ...item, hasScript: true } : item
                  ))
                  return { ...previous, scripts, providers: providersNext }
                })
                setConfirmRemove(false)
                setMessage({ kind: 'success', key: 'saved' })
              } catch (error) {
                setMessage({ kind: 'error', text: String(error?.message ?? error) })
              } finally {
                setBusy('')
              }
            }

            const onRemove = async () => {
              if (isBusy) return
              setBusy('remove')
              setMessage(null)
              try {
                const result = await requestJson(SAVE_URL, {
                  method: 'POST',
                  body: JSON.stringify({ provider: providerId, script: null }),
                })
                if (result.ok !== true) throw new Error(result.error ?? t('remove'))
                setData(previous => {
                  if (previous === null) return previous
                  const scripts = { ...(previous.scripts ?? {}) }
                  delete scripts[providerId]
                  const providersNext = (previous.providers ?? []).map(item => (
                    item.id === providerId ? { ...item, hasScript: false } : item
                  ))
                  return { ...previous, scripts, providers: providersNext }
                })
                setDrafts(previous => ({ ...previous, [providerId]: '' }))
                setConfirmRemove(false)
                setTestResult(null)
                setMessage({ kind: 'success', key: 'removed' })
              } catch (error) {
                setMessage({ kind: 'error', text: String(error?.message ?? error) })
              } finally {
                setBusy('')
              }
            }

            const dotClass = `cmd-dot${credential.ok === true ? ' cmd-dot-ok' : credential.ok === false ? ' cmd-dot-bad' : ''}`

            return el('div', { className: 'cmd-editor' },
              el('div', { className: 'cmd-meta' },
                el('span', { style: { wordBreak: 'break-all' } },
                  t('baseUrlLine', { url: provider.baseURL ?? t('baseUrlMissing') }),
                ),
                el('span', null, el('span', { className: dotClass }), credential.text),
              ),
              !provider.baseURL && !provider.apiKeyEnv
                ? el('p', { className: 'cmd-hint' }, t('providerNotConfigured'))
                : null,
              el('div', { className: 'cmd-field' },
                el('label', { className: 'cmd-label', htmlFor: 'cmd-template' }, t('templateLabel')),
                el('select', {
                  id: 'cmd-template',
                  className: 'cmd-control',
                  value: templateKey,
                  disabled: isBusy,
                  onChange: event => chooseTemplate(event.target.value),
                },
                  el('option', { value: '', disabled: true }, t('templatePlaceholder')),
                  (data?.presets ?? []).map(preset => el('option', { key: preset.id, value: preset.id },
                    preset.id === 'openai' ? t('templateOpenAI') : preset.id,
                  )),
                ),
              ),
              el('div', { className: 'cmd-field' },
                el('div', { className: 'cmd-row' },
                  el('label', { className: 'cmd-label', htmlFor: 'cmd-script' }, t('scriptLabel')),
                  el('span', { className: 'cmd-spacer' }),
                  dirty ? el('span', { className: 'cmd-hint' }, t('unsaved')) : null,
                ),
                el('p', { className: 'cmd-hint' }, t('scriptHint')),
                el('textarea', {
                  id: 'cmd-script',
                  className: 'cmd-textarea',
                  value: draft,
                  placeholder: t('scriptPlaceholder'),
                  spellCheck: false,
                  readOnly: isBusy,
                  onChange: event => updateDraft(event.target.value),
                }),
              ),
              el('div', { className: 'cmd-row' },
                el('button', {
                  type: 'button',
                  className: 'cmd-button cmd-button-primary',
                  disabled: isBusy || noDraft,
                  title: noDraft ? t('scriptRequired') : undefined,
                  onClick: onTest,
                }, busy === 'test' ? t('testing') : t('test')),
                el('button', {
                  type: 'button',
                  className: 'cmd-button',
                  disabled: isBusy || noDraft || !dirty,
                  onClick: onSave,
                }, busy === 'save' ? t('saving') : t('save')),
                el('button', {
                  type: 'button',
                  className: 'cmd-button',
                  disabled: isBusy || !dirty,
                  onClick: () => {
                    setDrafts(previous => ({ ...previous, [providerId]: savedScript }))
                    setTestResult(null)
                    setMessage(null)
                    setConfirmRemove(false)
                  },
                }, t('reset')),
                el('span', { className: 'cmd-spacer' }),
                savedScript !== ''
                  ? (confirmRemove
                    ? el(React.Fragment, null,
                      el('span', { className: 'cmd-hint' }, t('removeConfirmPrompt', { provider: providerId })),
                      el('button', {
                        type: 'button',
                        className: 'cmd-button cmd-button-danger',
                        disabled: isBusy,
                        onClick: onRemove,
                      }, busy === 'remove' ? t('removing') : t('confirmRemove')),
                      el('button', {
                        type: 'button',
                        className: 'cmd-button',
                        disabled: isBusy,
                        onClick: () => setConfirmRemove(false),
                      }, t('cancel')),
                    )
                    : el('button', {
                      type: 'button',
                      className: 'cmd-button cmd-button-danger',
                      disabled: isBusy,
                      onClick: () => setConfirmRemove(true),
                    }, t('remove')))
                  : null,
              ),
              messageBox,
              renderTestResult(),
            )
          }

          const list = providers.map((provider) => {
            const isEditing = editingId === provider.id
            const credential = credentialInfoFor(provider, t)
            const dotClass = `cmd-dot${credential.ok === true ? ' cmd-dot-ok' : credential.ok === false ? ' cmd-dot-bad' : ''}`
            return el(React.Fragment, { key: provider.id },
              el('div', { className: `cmd-provider-row${isEditing ? ' cmd-provider-open' : ''}` },
                el('div', { className: 'cmd-provider-main' },
                  el('span', { className: 'cmd-provider-name' }, provider.name === provider.id ? provider.id : provider.name),
                  provider.name !== provider.id ? el('span', { className: 'cmd-provider-id' }, provider.id) : null,
                  el('span', {
                    className: `cmd-badge${provider.hasScript ? ' cmd-badge-ok' : ''}`,
                  }, provider.hasScript ? t('configuredBadge') : t('notConfiguredBadge')),
                ),
                el('span', { className: 'cmd-spacer' }),
                el('span', { className: dotClass, title: credential.text }),
                el('button', {
                  type: 'button',
                  className: 'cmd-button',
                  disabled: isBusy,
                  onClick: () => toggleEditor(provider.id),
                }, isEditing ? t('closeEditor') : t('edit')),
              ),
              isEditing ? renderEditor(provider) : null,
            )
          })

          return withShell(header,
            providers.length === 0
              ? el('div', { className: 'cmd-message cmd-message-info' }, t('providerEmpty'))
              : el('div', { className: 'cmd-list' }, ...list),
            helpSection,
          )
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'provider-model-list',
          order: 15,
          label: () => t('nav'),
        }, SettingsSection))
      },
    }
  },
})
