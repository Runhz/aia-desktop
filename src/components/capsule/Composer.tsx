import { press } from '../../press'
import React from 'react'
import { IMAGE_MIME_TYPES } from '@shared/constants'
import type { AppConfig, MessageImage, SelectionPayload, ThinkingLevel } from '@shared/types'
import {
  BrandMark,
  CloseIcon,
  GlobeSearchIcon,
  ImageAttachIcon,
  ModelLayersIcon,
  QuoteIcon,
  SendArrowIcon,
  StopSquareIcon,
  ThinkingSparkIcon,
} from '../icons/Icons'

const SLASH_COMMANDS = [
  { cmd: '/clear', label: '新建对话', desc: '清空当前上下文并开启新对话' },
  { cmd: '/wide', label: '切换全屏', desc: '进入或退出全屏阅读' },
  { cmd: '/theme', label: '切换浅色/暗色', desc: '在宣纸浅色与暖炭暗色间切换' },
  { cmd: '/history', label: '历史记录', desc: '打开或收起历史对话抽屉' },
  { cmd: '/settings', label: '打开设置', desc: '配置模型服务、外观与划词动作' },
] as const

export function Composer({
  expanded,
  draft,
  images,
  selection,
  config,
  busy,
  preparing,
  searchArmed,
  settingsOpen,
  historyOpen,
  unreadReply,
  editorRef,
  onDraftChange,
  onSend,
  onStop,
  onAddImages,
  onRemoveImage,
  onClearSelection,
  onToggleSearch,
  onCycleThinking,
  onSelectProfileAndModel,
  onFetchModels,
  onSlashCommand,
  onExpand,
  onWarmHover,
  onRecallLastPrompt,
}: {
  expanded: boolean
  draft: string
  images: MessageImage[]
  selection?: SelectionPayload
  config?: AppConfig
  busy: boolean
  preparing: boolean
  searchArmed: boolean
  settingsOpen: boolean
  historyOpen: boolean
  unreadReply?: boolean
  editorRef: React.RefObject<HTMLTextAreaElement>
  onDraftChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onAddImages: (files: File[]) => void
  onRemoveImage: (index: number) => void
  onClearSelection: () => void
  onToggleSearch: () => void
  onCycleThinking: (next: ThinkingLevel) => void
  onSelectProfileAndModel: (profileId: string, model: string) => Promise<boolean>
  onFetchModels: (profileId: string, baseUrl: string) => Promise<string[]>
  onSlashCommand: (cmd: string) => void
  onExpand: () => void
  onWarmHover: () => void
  onRecallLastPrompt?: () => string | undefined
}) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const modelAnchorRef = React.useRef<HTMLDivElement>(null)
  const [modelOpen, setModelOpen] = React.useState(false)
  const [modelClosing, setModelClosing] = React.useState(false)
  const [modelFilter, setModelFilter] = React.useState('')
  const [fetchedModels, setFetchedModels] = React.useState<{ baseUrl: string; models: string[] }>()
  const [fetchingModels, setFetchingModels] = React.useState(false)
  const [modelHint, setModelHint] = React.useState('')
  const closePopoverTimer = React.useRef<number>()

  const closeModelMenu = React.useCallback(() => {
    if (!modelOpen || modelClosing) return
    setModelClosing(true)
    window.clearTimeout(closePopoverTimer.current)
    closePopoverTimer.current = window.setTimeout(() => {
      setModelOpen(false)
      setModelClosing(false)
    }, 150)
  }, [modelOpen, modelClosing])

  React.useEffect(() => () => window.clearTimeout(closePopoverTimer.current), [])

  const activeProfile = config?.profiles.find((p) => p.id === config.activeProfileId) ?? config?.profiles[0]
  const showSlash = expanded && draft.startsWith('/') && !draft.includes('\n') && !draft.includes(' ')
  const slashMatches = showSlash ? SLASH_COMMANDS.filter((c) => c.cmd.startsWith(draft.toLowerCase())) : []

  React.useEffect(() => {
    if (!modelOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !modelAnchorRef.current?.contains(e.target)) {
        closeModelMenu()
      }
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeModelMenu()
        editorRef.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onEsc, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onEsc, true)
    }
  }, [modelOpen, closeModelMenu, editorRef])

  const handleLoadModels = async () => {
    if (!activeProfile || fetchingModels) return
    setFetchingModels(true)
    setModelHint('')
    try {
      const models = await onFetchModels(activeProfile.id, activeProfile.baseUrl)
      setFetchedModels({ baseUrl: activeProfile.baseUrl, models })
      if (!models.length) setModelHint('接口未返回模型列表，可直接输入模型名。')
    } catch {
      setModelHint('获取模型列表失败，可直接输入模型名后回车切换。')
    } finally {
      setFetchingModels(false)
    }
  }

  const candidateModels = React.useMemo(() => {
    if (!activeProfile) return []
    const remote = fetchedModels?.baseUrl === activeProfile.baseUrl ? fetchedModels.models : []
    const merged = Array.from(new Set([...activeProfile.favoriteModels, ...remote]))
    const needle = modelFilter.trim().toLowerCase()
    return needle ? merged.filter((m) => m.toLowerCase().includes(needle)) : merged
  }, [activeProfile, fetchedModels, modelFilter])

  const nextThinking = (): ThinkingLevel => {
    const cur = config?.thinkingLevel ?? 'low'
    if (cur === 'off') return 'low'
    if (cur === 'low') return 'high'
    return 'off'
  }

  const thinkingLabel =
    config?.thinkingLevel === 'high' ? '深思考' : config?.thinkingLevel === 'low' ? '轻思考' : '思考关'

  const canSend = Boolean(draft.trim() || images.length || selection)

  return (
    <>
      {(selection || images.length > 0) && (
        <div className="attachments-strip">
          {selection && (
            <span className="quote-chip" title={selection.text}>
              <span className="quote-chip-tag">
                <QuoteIcon size={11} />
                <span>{selection.label || '引用'}</span>
              </span>
              <span className="quote-chip-text">{selection.text}</span>
              <button type="button" className="quote-chip-close" aria-label="移除引用" onClick={onClearSelection}>
                <CloseIcon size={11} />
              </button>
            </span>
          )}
          {images.map((img, index) => (
            <span key={`${index}-${img.name}`} className="attachment-thumb">
              <img src={img.dataUrl} alt={img.name} />
              <button
                type="button"
                className="attachment-remove"
                aria-label={`移除 ${img.name}`}
                onClick={() => onRemoveImage(index)}
              >
                <CloseIcon size={10} />
              </button>
            </span>
          ))}
        </div>
      )}

      <form
        className="composer-wrap"
        onSubmit={(e) => {
          e.preventDefault()
          onSend()
        }}
      >
        {slashMatches.length > 0 && (
          <div className="popover-card" style={{ bottom: 'calc(100% + 8px)', left: 10 }}>
            <span className="popover-section-label">快捷指令</span>
            <div className="popover-list">
              {slashMatches.map((item) => (
                <button key={item.cmd} type="button" className="popover-item" onClick={() => onSlashCommand(item.cmd)}>
                  <span>
                    <strong>{item.cmd}</strong> · {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="composer-compact-row">
          {!expanded && (
            <button
              type="button"
              className="composer-spark-badge"
              title="展开 素问"
              aria-label="展开 素问"
              onPointerDown={(e) =>
                press(e.nativeEvent, e.currentTarget, 200, 8, onExpand, (held) => void window.aia.beginOrbDrag('capsule', held))
              }
              onClick={(e) => {
                if (e.detail === 0) onExpand()
              }}
            >
              <BrandMark size={17} />
              {busy && <span className="badge-spin" aria-hidden="true" />}
              {!busy && unreadReply && <span className="badge-dot" aria-hidden="true" />}
            </button>
          )}

          <textarea
            ref={editorRef}
            rows={1}
            className="composer-input"
            value={draft}
            maxLength={12_000}
            spellCheck={false}
            placeholder={
              selection
                ? '补充关于这段选区的问题…'
                : expanded
                  ? '继续提问，输入 / 查看快捷指令…'
                  : '问点什么，或粘贴图片…'
            }
            aria-label="输入问题"
            onFocus={onWarmHover}
            onChange={(e) => onDraftChange(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files]
              if (files.length) {
                e.preventDefault()
                onAddImages(files)
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'ArrowUp' &&
                !draft &&
                !e.shiftKey &&
                !e.altKey &&
                !e.ctrlKey &&
                !e.metaKey &&
                onRecallLastPrompt
              ) {
                const prev = onRecallLastPrompt()
                if (prev) {
                  e.preventDefault()
                  onDraftChange(prev)
                  requestAnimationFrame(() => {
                    const el = editorRef.current
                    if (el) el.setSelectionRange(prev.length, prev.length)
                  })
                  return
                }
              }
              if (
                e.key === 'Enter' &&
                e.nativeEvent.keyCode !== 229 &&
                !e.nativeEvent.isComposing &&
                !e.shiftKey &&
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey
              ) {
                e.preventDefault()
                if (slashMatches.length === 1 && draft.trim() === slashMatches[0].cmd) {
                  onSlashCommand(slashMatches[0].cmd)
                } else {
                  onSend()
                }
              }
            }}
          />

          {!expanded && (
            <button type="submit" className="send-btn" aria-label="发送" title="发送" disabled={busy || !canSend}>
              <SendArrowIcon size={16} />
            </button>
          )}
        </div>

        {expanded && (
          <div className="composer-toolbar">
            <div className="composer-tools-left">
              <button
                type="button"
                className="tool-icon-btn"
                title="添加图片 (最多 4 张)"
                aria-label="添加图片"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageAttachIcon size={16} />
              </button>
              <input
                ref={fileInputRef}
                hidden
                type="file"
                multiple
                accept={IMAGE_MIME_TYPES.join(',')}
                onChange={(e) => {
                  const files = [...(e.currentTarget.files ?? [])]
                  if (files.length) onAddImages(files)
                  e.currentTarget.value = ''
                }}
              />

              {!historyOpen && !settingsOpen && activeProfile && (
                <div className="popover-anchor" ref={modelAnchorRef}>
                  <button
                    type="button"
                    className="tool-pill"
                    aria-expanded={modelOpen && !modelClosing}
                    title={`当前配置：${activeProfile.name} · ${activeProfile.model}`}
                    onClick={() => {
                      setModelFilter('')
                      setModelHint('')
                      if (modelOpen) closeModelMenu()
                      else {
                        window.clearTimeout(closePopoverTimer.current)
                        setModelClosing(false)
                        setModelOpen(true)
                      }
                    }}
                  >
                    <ModelLayersIcon size={13} />
                    <span className="tool-pill-label">{activeProfile.model}</span>
                  </button>

                  {modelOpen && (
                    <div
                      className={`popover-card ${modelClosing ? 'is-closing' : ''}`}
                      role="dialog"
                      aria-label="快速切换模型"
                    >
                      {config && config.profiles.length > 1 && (
                        <>
                          <span className="popover-section-label">服务商配置</span>
                          <div className="profile-pills" style={{ marginBottom: 8 }}>
                            {config.profiles.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className="profile-pill"
                                aria-pressed={p.id === activeProfile.id}
                                onClick={() => {
                                  void onSelectProfileAndModel(p.id, p.model)
                                }}
                              >
                                {p.name}
                              </button>
                            ))}
                          </div>
                        </>
                      )}

                      <span className="popover-section-label">筛选或手动输入模型名</span>
                      <div className="popover-row">
                        <input
                          className="popover-input"
                          autoFocus
                          placeholder="输入模型 ID 回车切换…"
                          value={modelFilter}
                          onChange={(e) => setModelFilter(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing && modelFilter.trim()) {
                              e.preventDefault()
                              void onSelectProfileAndModel(activeProfile.id, modelFilter.trim()).then((ok) => {
                                if (ok) closeModelMenu()
                              })
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={fetchingModels}
                          onClick={handleLoadModels}
                        >
                          {fetchingModels ? '拉取中…' : '刷新'}
                        </button>
                      </div>

                      {modelHint && (
                        <div className="inline-status" style={{ marginBottom: 5 }}>
                          {modelHint}
                        </div>
                      )}

                      <div className="popover-list">
                        {candidateModels.map((modelId) => (
                          <button
                            key={modelId}
                            type="button"
                            className="popover-item"
                            aria-pressed={activeProfile.model === modelId}
                            onClick={() => {
                              void onSelectProfileAndModel(activeProfile.id, modelId).then((ok) => {
                                if (ok) closeModelMenu()
                              })
                            }}
                          >
                            <span className="popover-item-text">{modelId}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeProfile?.supportsThinking && !historyOpen && !settingsOpen && (
                <button
                  type="button"
                  className="tool-pill"
                  aria-pressed={(config?.thinkingLevel ?? 'low') !== 'off'}
                  title="点击切换深度思考强度（关 / 轻 / 深）"
                  onClick={() => onCycleThinking(nextThinking())}
                >
                  <ThinkingSparkIcon size={13} />
                  <span>{thinkingLabel}</span>
                </button>
              )}

              {config?.hasSearchKey && !historyOpen && !settingsOpen && !selection && (
                <button
                  type="button"
                  className={`tool-pill ${searchArmed ? 'is-search-armed' : ''}`}
                  aria-pressed={searchArmed}
                  title={searchArmed ? '下一条发送将先执行一次 DeepSeek 官方联网搜索' : '为下一条启用一次联网搜索'}
                  onClick={onToggleSearch}
                >
                  <GlobeSearchIcon size={13} />
                  <span>联网</span>
                </button>
              )}
            </div>

            <div className="composer-tools-right">
              {busy ? (
                <button
                  type="button"
                  className="send-btn is-stop"
                  aria-label="停止生成"
                  title="停止生成"
                  disabled={preparing}
                  onClick={onStop}
                >
                  <StopSquareIcon size={15} />
                </button>
              ) : (
                <button type="submit" className="send-btn" aria-label="发送" title="发送 (Enter)" disabled={!canSend}>
                  <SendArrowIcon size={16} />
                </button>
              )}
            </div>
          </div>
        )}
      </form>
    </>
  )
}
