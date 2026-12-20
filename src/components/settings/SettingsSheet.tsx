import React from 'react'
import { DEFAULT_SELECTION_ACTIONS, PROVIDER_PRESETS } from '@shared/constants'
import type {
  AppConfig,
  AppPreferences,
  CodeThemeMode,
  LegacyImportResult,
  ProviderProfileInput,
  ProviderProtocol,
  SelectionActionItem,
  TestConnectionResult,
  ThemeMode,
  ThinkingLevel,
  TranslateStyle
} from '@shared/types'
import { ImportIcon, MonitorIcon, MoonIcon, PlusIcon, SunIcon } from '../icons/Icons'

type SettingsTab = 'providers' | 'appearance' | 'selection' | 'data'

function SlidingSegmented<T extends string>({
  ariaLabel,
  value,
  options,
  onChange
}: {
  ariaLabel: string
  value: T
  options: Array<[T, string, React.ComponentType<{ size?: number }>?]>
  onChange: (next: T) => void
}) {
  const activeIdx = Math.max(
    0,
    options.findIndex(([id]) => id === value)
  )
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      <span
        className="segmented-thumb"
        aria-hidden="true"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${activeIdx * 100}%)`
        }}
      />
      {options.map(([id, label, Icon]) => (
        <button
          key={id}
          type="button"
          className="segmented-btn"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          {Icon && <Icon size={13} />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}

export function SettingsSheet({
  config,
  onSaveProfile,
  onDeleteProfile,
  onSelectProfile,
  onSavePreferences,
  onSaveSearchKey,
  onTestConnection,
  onListModels,
  onImportLegacy,
  onClose
}: {
  config: AppConfig
  onSaveProfile: (input: ProviderProfileInput) => Promise<void>
  onDeleteProfile: (id: string) => Promise<void>
  onSelectProfile: (id: string) => Promise<void>
  onSavePreferences: (prefs: Partial<AppPreferences>) => Promise<void>
  onSaveSearchKey: (input: { searchApiKey?: string; clearSearchKey?: boolean }) => Promise<void>
  onTestConnection: (input: {
    profileId?: string
    protocol: ProviderProtocol
    baseUrl: string
    apiKey?: string
  }) => Promise<TestConnectionResult>
  onListModels: (input: {
    profileId?: string
    protocol: ProviderProtocol
    baseUrl: string
    apiKey?: string
  }) => Promise<string[]>
  onImportLegacy: () => Promise<LegacyImportResult>
  onClose: () => void
}) {
  const [tab, setTab] = React.useState<SettingsTab>('providers')

  const activeProfile = config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0]
  const [editingId, setEditingId] = React.useState<string | undefined>(activeProfile.id)
  const [name, setName] = React.useState(activeProfile.name)
  const [protocol, setProtocol] = React.useState<ProviderProtocol>(activeProfile.protocol)
  const [baseUrl, setBaseUrl] = React.useState(activeProfile.baseUrl)
  const [model, setModel] = React.useState(activeProfile.model)
  const [apiKey, setApiKey] = React.useState('')
  const [supportsImages, setSupportsImages] = React.useState(activeProfile.supportsImages)
  const [supportsThinking, setSupportsThinking] = React.useState(activeProfile.supportsThinking)
  const [models, setModels] = React.useState<string[]>([])
  const [testResult, setTestResult] = React.useState<TestConnectionResult | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [testing, setTesting] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')

  const [searchKey, setSearchKey] = React.useState('')
  const [clearSearchKey, setClearSearchKey] = React.useState(false)

  const [actions, setActions] = React.useState<SelectionActionItem[]>(config.selectionActions)
  const [importResult, setImportResult] = React.useState<LegacyImportResult | null>(null)
  const tabsRef = React.useRef<HTMLDivElement>(null)
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({})
  const [indicator, setIndicator] = React.useState<{ left: number; width: number }>({ left: 0, width: 0 })

  const tabItems = React.useMemo<Array<[SettingsTab, string]>>(() => {
    const list: Array<[SettingsTab, string]> = [
      ['providers', '模型服务'],
      ['appearance', '外观与动效'],
      ['selection', '划词与翻译']
    ]
    if (config.hasLegacyTrialData) list.push(['data', '数据迁移'])
    return list
  }, [config.hasLegacyTrialData])

  React.useLayoutEffect(() => {
    const activeEl = tabRefs.current[tab]
    if (activeEl) {
      setIndicator({ left: activeEl.offsetLeft + 6, width: Math.max(0, activeEl.offsetWidth - 12) })
    }
  }, [tab, tabItems])

  const loadIntoForm = (id: string) => {
    const p = config.profiles.find((x) => x.id === id)
    if (!p) return
    setEditingId(p.id)
    setName(p.name)
    setProtocol(p.protocol)
    setBaseUrl(p.baseUrl)
    setModel(p.model)
    setApiKey('')
    setSupportsImages(p.supportsImages)
    setSupportsThinking(p.supportsThinking)
    setModels([])
    setTestResult(null)
    setError('')
    setNotice('')
  }

  const applyPreset = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    setEditingId(undefined)
    setName(preset.name)
    setProtocol(preset.protocol)
    setBaseUrl(preset.baseUrl)
    setModel(preset.defaultModel)
    setApiKey('')
    setSupportsImages(preset.supportsImages)
    setSupportsThinking(preset.supportsThinking)
    setModels(preset.favoriteModels)
    setTestResult(null)
    setError('')
    setNotice('已填入模板，填写 API Key 后点击保存即可启用。')
  }

  const editingProfile = editingId ? config.profiles.find((p) => p.id === editingId) : undefined

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await onSaveProfile({
        id: editingId,
        name,
        protocol,
        baseUrl,
        model,
        apiKey: apiKey.trim() || undefined,
        supportsImages,
        supportsThinking
      })
      setApiKey('')
      setNotice('模型服务配置已保存并加密存储。')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleTestAndFetch = async () => {
    setTesting(true)
    setError('')
    setTestResult(null)
    try {
      const res = await onTestConnection({
        profileId: editingId,
        protocol,
        baseUrl,
        apiKey: apiKey.trim() || undefined
      })
      setTestResult(res)
      if (res.ok) {
        try {
          const fetched = await onListModels({
            profileId: editingId,
            protocol,
            baseUrl,
            apiKey: apiKey.trim() || undefined
          })
          setModels(fetched)
        } catch {
          // Ignore model list failure after ping succeeds
        }
      }
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="settings-sheet" aria-label="设置">
      <div className="settings-tabs" role="tablist" ref={tabsRef}>
        {tabItems.map(([id, label]) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el
            }}
            type="button"
            role="tab"
            className="settings-tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
        <span
          className="settings-tab-indicator"
          aria-hidden="true"
          style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
        />
      </div>

      <div className="settings-scroll">
        <div key={tab} className="settings-tab-panel">
        {tab === 'providers' && (
          <>
            <div className="settings-card">
              <h3>已保存配置（切换不会丢失密钥）</h3>
              <div className="profile-pills">
                {config.profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="profile-pill"
                    aria-pressed={p.id === editingId}
                    onClick={() => {
                      loadIntoForm(p.id)
                      if (p.id !== config.activeProfileId) {
                        void onSelectProfile(p.id)
                      }
                    }}
                  >
                    <span>{p.name}</span>
                    {p.id === config.activeProfileId && <small>· 当前</small>}
                  </button>
                ))}
                <button
                  type="button"
                  className="profile-pill"
                  onClick={() => applyPreset('openai-official')}
                >
                  <PlusIcon size={12} />
                  <span>新建配置</span>
                </button>
              </div>

              <div className="preset-row">
                <span className="preset-label">快速填入预设</span>
                <div className="preset-chips">
                  {PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="preset-chip"
                      onClick={() => applyPreset(preset.id)}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <form className="settings-card" onSubmit={handleSaveProfile}>
              <h3>{editingProfile ? `编辑：${editingProfile.name}` : '添加新模型配置'}</h3>

              <label className="field-label">
                配置名称
                <input
                  className="field-input"
                  value={name}
                  required
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <SlidingSegmented<ProviderProtocol>
                ariaLabel="接口协议"
                value={protocol}
                options={[
                  ['openai', 'OpenAI 兼容'],
                  ['anthropic', 'Anthropic Claude']
                ]}
                onChange={setProtocol}
              />

              <label className="field-label">
                API 地址
                <input
                  className="field-input"
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </label>

              <label className="field-label">
                API Key
                <input
                  className="field-input"
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  placeholder={editingProfile?.hasKey ? '已通过本机 DPAPI 加密保存（留空则保持不变）' : '输入 API Key（本地模型可留空）'}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </label>

              <label className="field-label">
                默认模型 ID
                <input
                  className="field-input"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              </label>

              {models.length > 0 && (
                <label className="field-label">
                  从服务端列表选择
                  <select
                    className="field-select"
                    value={models.includes(model) ? model : ''}
                    onChange={(e) => {
                      if (e.target.value) setModel(e.target.value)
                    }}
                  >
                    <option value="" disabled>
                      选择模型…
                    </option>
                    {models.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={supportsImages}
                  onChange={(e) => setSupportsImages(e.target.checked)}
                />
                <span>支持多模态图片理解</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={supportsThinking}
                  onChange={(e) => setSupportsThinking(e.target.checked)}
                />
                <span>支持深度思考 / 思维链展示</span>
              </label>

              {testResult && (
                <div className={`inline-status ${testResult.ok ? 'is-ok' : 'is-err'}`}>
                  {testResult.message}
                </div>
              )}
              {notice && <div className="inline-status is-ok">{notice}</div>}
              {error && <div className="inline-status is-err">{error}</div>}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                <button type="button" className="btn-secondary" disabled={testing || saving} onClick={handleTestAndFetch}>
                  {testing ? '测试并拉取中…' : '测试连接并获取模型'}
                </button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? '保存中…' : '保存配置'}
                </button>
                {editingProfile && config.profiles.length > 1 && (
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={saving}
                    onClick={() => {
                      void onDeleteProfile(editingProfile.id).then(() => {
                        const fallback = config.profiles.find((p) => p.id !== editingProfile.id)
                        if (fallback) loadIntoForm(fallback.id)
                      })
                    }}
                  >
                    删除此配置
                  </button>
                )}
              </div>
            </form>

            <div className="settings-card">
              <h3>DeepSeek 官方单次联网搜索（可选）</h3>
              <label className="field-label">
                独立搜索 Key
                <input
                  className="field-input"
                  type="password"
                  autoComplete="off"
                  value={searchKey}
                  placeholder={
                    clearSearchKey
                      ? '保存后移除独立搜索 Key'
                      : config.hasSeparateSearchKey
                        ? '已加密保存，留空不更换'
                        : '直连 DeepSeek 官方时可自动复用主 Key'
                  }
                  onChange={(e) => {
                    setSearchKey(e.target.value)
                    setClearSearchKey(false)
                  }}
                />
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    void onSaveSearchKey({
                      searchApiKey: searchKey.trim() || undefined,
                      clearSearchKey
                    }).then(() => {
                      setSearchKey('')
                      setClearSearchKey(false)
                      setNotice('搜索 Key 设置已更新。')
                    })
                  }}
                >
                  更新搜索 Key
                </button>
                {config.hasSeparateSearchKey && (
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => setClearSearchKey((v) => !v)}
                  >
                    {clearSearchKey ? '取消移除' : '移除独立 Key'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'appearance' && (
          <>
            <div className="settings-card">
              <h3>界面主题</h3>
              <SlidingSegmented<ThemeMode>
                ariaLabel="界面主题"
                value={config.theme}
                options={[
                  ['light', '宣纸浅色', SunIcon],
                  ['dark', '暖炭暗色', MoonIcon],
                  ['system', '跟随系统', MonitorIcon]
                ]}
                onChange={(mode) => void onSavePreferences({ theme: mode })}
              />
            </div>

            <div className="settings-card">
              <h3>悬浮球与停靠</h3>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.orbAlwaysOnTop}
                  onChange={(e) => void onSavePreferences({ orbAlwaysOnTop: e.target.checked })}
                />
                <span>悬浮球始终置顶</span>
              </label>
            </div>

            <div className="settings-card">
              <h3>浅色模式下的代码块质感</h3>
              <SlidingSegmented<CodeThemeMode>
                ariaLabel="代码块质感"
                value={config.codeTheme}
                options={[
                  ['paper', '温润暖石（一体纸感）'],
                  ['dark', '深邃暖炭（高对比）']
                ]}
                onChange={(mode) => void onSavePreferences({ codeTheme: mode })}
              />
            </div>

            <div className="settings-card">
              <h3>默认思考强度与动效</h3>
              <SlidingSegmented<ThinkingLevel>
                ariaLabel="默认思考强度"
                value={config.thinkingLevel}
                options={[
                  ['off', '关闭'],
                  ['low', '轻度'],
                  ['high', '深度']
                ]}
                onChange={(level) => void onSavePreferences({ thinkingLevel: level })}
              />

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.reducedMotionOverride}
                  onChange={(e) => void onSavePreferences({ reducedMotionOverride: e.target.checked })}
                />
                <span>减弱界面动画与呼吸光效（遵循无障碍偏好）</span>
              </label>
            </div>
          </>
        )}

        {tab === 'selection' && (
          <>
            <div className="settings-card">
              <h3>翻译与截图（Ctrl+Q 划词 · Alt+S 截图）</h3>
              <SlidingSegmented<TranslateStyle>
                ariaLabel="默认翻译风格"
                value={config.translateStyle}
                options={[
                  ['standard', '标准译文'],
                  ['academic', '学术论文']
                ]}
                onChange={(translateStyle) => void onSavePreferences({ translateStyle })}
              />

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.fastTranslateRef}
                  onChange={(e) => void onSavePreferences({ fastTranslateRef: e.target.checked })}
                />
                <span>划词翻译附带微软免 Key 快译参考（零常驻占用）</span>
              </label>
            </div>

            <div className="settings-card">
              <h3>Ctrl+Q 划词悬浮胶囊动作</h3>
              {actions.map((item, idx) => (
                <div
                  key={item.id}
                  style={{
                    padding: '9px 10px',
                    borderRadius: 10,
                    background: 'var(--bg-recessed)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span className="selection-pill-kbd">{idx + 1}</span>
                    <input
                      className="field-input"
                      value={item.label}
                      maxLength={20}
                      placeholder="按钮名"
                      onChange={(e) =>
                        setActions((prev) =>
                          prev.map((a) => (a.id === item.id ? { ...a, label: e.target.value } : a))
                        )
                      }
                    />
                    <label className="checkbox-row" style={{ flex: 'none' }}>
                      <input
                        type="checkbox"
                        checked={item.autoSend}
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((a) => (a.id === item.id ? { ...a, autoSend: e.target.checked } : a))
                          )
                        }
                      />
                      <span>秒发</span>
                    </label>
                  </div>
                  {item.kind === 'translate' ? (
                    <div className="selection-translate-note">
                      内置翻译：自动关闭深度思考，回复支持一键切换「标准 / 学术」
                    </div>
                  ) : (
                    item.kind !== 'ask' && (
                      <textarea
                        className="field-textarea"
                        value={item.prompt}
                        placeholder="发送给 AI 的指令提示词…"
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((a) => (a.id === item.id ? { ...a, prompt: e.target.value } : a))
                          )
                        }
                      />
                    )
                  )}
                </div>
              ))}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void onSavePreferences({ selectionActions: actions })}
                >
                  保存划词动作
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setActions(DEFAULT_SELECTION_ACTIONS)
                    void onSavePreferences({ selectionActions: DEFAULT_SELECTION_ACTIONS })
                  }}
                >
                  恢复默认
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'data' && (
          <div className="settings-card">
            <h3>从旧版 AIA 试用版无损导入</h3>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
              {config.hasLegacyTrialData
                ? '检测到本机存在原 AIA 试用版数据（%APPDATA%\\AIA-Desktop-Trial）。点击下方按钮可只读复制历史对话、模型配置和窗口位置到当前新版工作室，绝不会改动原版数据。'
                : '未在本机检测到旧版 AIA 试用版目录。'}
            </p>
            {config.hasLegacyTrialData && (
              <div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    void onImportLegacy().then(setImportResult)
                  }}
                >
                  <ImportIcon size={14} />
                  <span>一键无损导入历史与配置</span>
                </button>
              </div>
            )}
            {importResult && (
              <div className="inline-status is-ok">
                导入完成：新增 {importResult.importedSessions} 条对话（跳过重复 {importResult.skippedSessions} 条）
                {importResult.importedProvider ? '，已迁移模型配置' : ''}
                {importResult.importedSearchKey ? '与搜索密钥' : ''}。
              </div>
            )}
            <div style={{ marginTop: 6 }}>
              <button type="button" className="btn-secondary" onClick={onClose}>
                返回对话
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </section>
  )
}
