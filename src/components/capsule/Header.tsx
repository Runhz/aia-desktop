import React from 'react'
import type { WindowMode } from '@shared/types'
import {
  BrandMark,
  CollapseWidthIcon,
  ExpandWidthIcon,
  HistoryIcon,
  MinimizeIcon,
  PinTopIcon,
  PlusIcon,
  SettingsIcon,
} from '../icons/Icons'

export function Header({
  detached,
  windowMode,
  historyOpen,
  settingsOpen,
  busy,
  sessionTitle,
  pinnedOnTop,
  onNewChat,
  onToggleHistory,
  onToggleWide,
  onToggleSettings,
  onTogglePinTop,
  onRenameTitle,
  onDock,
  onCollapse,
}: {
  detached: boolean
  windowMode: WindowMode
  historyOpen: boolean
  settingsOpen: boolean
  busy: boolean
  sessionTitle?: string
  pinnedOnTop?: boolean
  onNewChat: () => void
  onToggleHistory: () => void
  onToggleWide: () => void
  onToggleSettings: () => void
  onTogglePinTop?: () => void
  onRenameTitle?: (nextTitle: string) => Promise<boolean> | void
  onDock: () => void
  onCollapse: () => void
}) {
  const isWide = windowMode === 'wide'
  const [editingTitle, setEditingTitle] = React.useState(false)
  const [titleDraft, setTitleDraft] = React.useState('')

  React.useEffect(() => {
    setEditingTitle(false)
  }, [sessionTitle])

  const commitTitle = async () => {
    const trimmed = titleDraft.trim()
    setEditingTitle(false)
    if (!trimmed || trimmed === sessionTitle || !onRenameTitle) return
    await onRenameTitle(trimmed)
  }

  return (
    <header
      className="panel-header"
      onMouseDown={(e) => {
        if (!isWide && e.button === 0 && !(e.target as Element).closest('button,input')) void window.aia.startHeaderDrag()
      }}
    >
      <div className="brand-cluster">
        <button
          type="button"
          className="brand-home"
          title="缩回底部中央"
          aria-label="素问，缩回底部中央"
          onClick={onDock}
        >
          <BrandMark size={17} className="brand-mark" />
          <span className="wordmark">素问</span>
        </button>
        {sessionTitle &&
          (editingTitle ? (
            <input
              autoFocus
              className="header-title-input"
              maxLength={80}
              value={titleDraft}
              aria-label="修改对话标题"
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void commitTitle()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setEditingTitle(false)
                }
              }}
            />
          ) : (
            <button
              type="button"
              className="header-title-btn"
              title="点击重命名当前对话"
              disabled={busy || !onRenameTitle}
              onClick={() => {
                setTitleDraft(sessionTitle)
                setEditingTitle(true)
              }}
            >
              {sessionTitle}
            </button>
          ))}
      </div>

      <nav className="header-nav" aria-label="窗口与会话操作">
        <button
          type="button"
          className="icon-btn"
          disabled={busy}
          title="新对话 (Ctrl+N)"
          aria-label="新对话"
          onClick={onNewChat}
        >
          <PlusIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-pressed={historyOpen}
          title="历史记录 (Ctrl+H)"
          aria-label="历史记录"
          onClick={onToggleHistory}
        >
          <HistoryIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-btn screen-toggle"
          onMouseDown={e => { if (e.button === 0) e.preventDefault() }}
          aria-pressed={isWide}
          title={isWide ? '退出全屏 (Ctrl+\\)' : '全屏 (Ctrl+\\)'}
          aria-label={isWide ? '退出全屏' : '全屏'}
          onClick={onToggleWide}
        >
          <ExpandWidthIcon size={16} />
          <CollapseWidthIcon size={16} />
        </button>
        {onTogglePinTop && (
          <button
            type="button"
            className="icon-btn pin-toggle"
            aria-pressed={Boolean(pinnedOnTop)}
            title={pinnedOnTop ? '取消置顶 (Ctrl+T)' : '置顶窗口 (Ctrl+T)'}
            aria-label={pinnedOnTop ? '取消置顶' : '置顶窗口'}
            onClick={onTogglePinTop}
          >
            <PinTopIcon size={15} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-pressed={settingsOpen}
          title="设置 (Ctrl+,)"
          aria-label="设置"
          onClick={onToggleSettings}
        >
          <SettingsIcon size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={detached ? '缩回悬浮小球 (Esc)' : '收起为桌面胶囊 (Esc)'}
          aria-label={detached ? '缩回悬浮小球' : '收起为桌面胶囊'}
          onClick={onCollapse}
        >
          <MinimizeIcon size={16} />
        </button>
      </nav>
    </header>
  )
}
