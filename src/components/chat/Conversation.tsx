import React from 'react'
import { createPortal } from 'react-dom'
import { STARTER_PROMPTS } from '@shared/constants'
import type { ChatMessage, MessageImage, TranslateStyle } from '@shared/types'
import { ArrowDownIcon, BrandMark } from '../icons/Icons'
import { ImageLightbox } from './ImageLightbox'
import { MessageItem } from './MessageItem'

export interface LaunchMotion {
  requestId: string
  text: string
  fromCompact: boolean
  editorLeft: number
  editorTop: number
}

export function Conversation({
  messages,
  busy,
  stageText,
  launch,
  reducedMotion,
  receded,
  editingMessageId,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onReplay,
  onOpenExternal,
  onPickStarter
}: {
  messages: ChatMessage[]
  busy: boolean
  stageText?: string
  launch?: LaunchMotion
  reducedMotion: boolean
  receded?: boolean
  editingMessageId?: string
  onStartEdit: (message: ChatMessage) => void
  onSaveEdit: (messageId: string, nextText: string) => void
  onCancelEdit: () => void
  onReplay: (action: 'regenerate' | 'retry', opts?: { translateStyle?: TranslateStyle }) => void
  onOpenExternal: (url: string) => void
  onPickStarter: (prompt: string) => void
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const viewport = React.useRef<HTMLDivElement>(null)
  const transcriptContent = React.useRef<HTMLDivElement>(null)
  const latestBubble = React.useRef<HTMLDivElement>(null)
  const ghostRef = React.useRef<HTMLDivElement>(null)
  const followTail = React.useRef(true)
  const playedLaunch = React.useRef<string>()
  const [away, setAway] = React.useState(false)
  const [previewImage, setPreviewImage] = React.useState<MessageImage | null>(null)
  const [flyingGhost, setFlyingGhost] = React.useState<{ requestId: string; text: string } | null>(null)

  const scrollDown = React.useCallback(() => {
    const el = viewport.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  React.useEffect(() => {
    const el = transcriptContent.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (followTail.current) scrollDown()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [scrollDown])

  React.useLayoutEffect(() => {
    if (followTail.current) scrollDown()
    if (
      !followTail.current ||
      !launch ||
      !launch.text ||
      reducedMotion ||
      playedLaunch.current === launch.requestId ||
      !latestBubble.current ||
      !messages.some((m) => (m.localKey ?? m.id) === `sent-${launch.requestId}`)
    ) {
      return
    }
    playedLaunch.current = launch.requestId
    setFlyingGhost({ requestId: launch.requestId, text: launch.text })
  }, [messages, launch, reducedMotion, scrollDown])

  React.useLayoutEffect(() => {
    if (!flyingGhost || !launch || flyingGhost.requestId !== launch.requestId) return
    const ghost = ghostRef.current
    const bubble = latestBubble.current
    if (!ghost || !bubble) {
      setFlyingGhost(null)
      return
    }

    let anim: Animation | undefined
    const frame = requestAnimationFrame(() => {
      const destBox = bubble.getBoundingClientRect()
      const startX = launch.editorLeft
      const startY = launch.editorTop
      const endX = destBox.left + 13
      const endY = destBox.top + 8

      anim = ghost.animate(
        [
          {
            transform: `translate(${startX}px, ${startY}px) scale(1.05)`,
            opacity: 0.96
          },
          {
            transform: `translate(${startX + (endX - startX) * 0.62}px, ${startY + (endY - startY) * 0.66}px) scale(0.98)`,
            opacity: 0.85,
            offset: 0.56
          },
          {
            transform: `translate(${endX}px, ${endY}px) scale(0.93)`,
            opacity: 0
          }
        ],
        { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      )
      anim.onfinish = () => {
        setFlyingGhost((cur) => (cur?.requestId === launch.requestId ? null : cur))
      }
    })

    return () => {
      cancelAnimationFrame(frame)
      anim?.cancel()
    }
  }, [flyingGhost, launch])

  const lastUserIdx = messages.reduce((acc, m, idx) => (m.role === 'user' ? idx : acc), -1)

  return (
    <div ref={containerRef} className={`conversation ${receded ? 'is-receded' : ''}`}>
      <div
        ref={viewport}
        className="transcript"
        aria-label="对话内容"
        onScroll={() => {
          const el = viewport.current
          if (!el) return
          const atTail = el.scrollHeight - el.scrollTop - el.clientHeight < 52
          followTail.current = atTail
          setAway(!atTail)
        }}
      >
        <div className="transcript-content" ref={transcriptContent}>
          {!messages.length && (
            <div className="empty">
              <div className="empty-mark">
                <BrandMark size={28} />
              </div>
              <h2>今天想聊点什么？</h2>
              <p>
                直接提问、按 <strong>Alt+S</strong> 截图，或选中文本按 <strong>Ctrl+Q</strong> 唤出划词助手
              </p>
              <div className="starter-grid">
                {STARTER_PROMPTS.map((item, idx) => (
                  <button
                    key={item.title}
                    type="button"
                    className="starter-chip"
                    style={{ '--stagger': idx } as React.CSSProperties}
                    onClick={() => onPickStarter(item.prompt)}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message, index) => {
            const isLatest = index === messages.length - 1
            const pending = busy && isLatest && message.role === 'assistant' && !message.status
            const stableKey = message.localKey ?? message.id
            const skipEnterAnim = Boolean(launch && stableKey === `sent-${launch.requestId}`)
            return (
              <MessageItem
                key={stableKey}
                message={message}
                pending={pending}
                isLastUser={index === lastUserIdx}
                isLatest={isLatest}
                busy={busy}
                editingMessageId={editingMessageId}
                skipEnterAnim={skipEnterAnim}
                bubbleRef={index === lastUserIdx ? latestBubble : undefined}
                onStartEdit={onStartEdit}
                onSaveEdit={onSaveEdit}
                onCancelEdit={onCancelEdit}
                onReplay={onReplay}
                onOpenExternal={onOpenExternal}
                onPreviewImage={setPreviewImage}
              />
            )
          })}

          {busy && stageText && (
            <div className="message-status-note" role="status">
              {stageText}
            </div>
          )}
        </div>
      </div>

      {flyingGhost &&
        createPortal(
          <div ref={ghostRef} className="flying-text-ghost" aria-hidden="true">
            {flyingGhost.text}
          </div>,
          document.body
        )}

      <button
        type="button"
        className={`tail-button ${away ? 'is-visible' : ''}`}
        aria-hidden={!away}
        tabIndex={away ? 0 : -1}
        onClick={() => {
          followTail.current = true
          scrollDown()
          setAway(false)
        }}
      >
        <ArrowDownIcon size={13} />
        <span>回到最新</span>
      </button>

      <ImageLightbox image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  )
}
