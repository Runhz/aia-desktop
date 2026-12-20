import React from 'react'
import type { ChatMessage, MessageImage, TranslateStyle } from '@shared/types'
import {
  CheckDrawIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  EditPencilIcon,
  QuoteIcon,
  RefreshIcon,
  SendArrowIcon
} from '../icons/Icons'
import { CitationBar } from './CitationBar'
import { ThinkingBlock } from './ThinkingBlock'

const loadMarkdown = () => import('./StreamingMarkdown')
const LazyStreamingMarkdown = React.lazy(() => loadMarkdown().then((m) => ({ default: m.StreamingMarkdown })))

export function preloadMarkdown(): void {
  void loadMarkdown().catch(() => {})
}

const MATH_HINT_RE = /\\[([]|\$\$|\$[^$\n]+\$/

export const MessageItem = React.memo(function MessageItem({
  message,
  pending,
  isLastUser,
  isLatest,
  busy,
  editingMessageId,
  skipEnterAnim,
  bubbleRef,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onReplay,
  onOpenExternal,
  onPreviewImage
}: {
  message: ChatMessage
  pending: boolean
  isLastUser: boolean
  isLatest: boolean
  busy: boolean
  editingMessageId?: string
  skipEnterAnim?: boolean
  bubbleRef?: React.Ref<HTMLDivElement>
  onStartEdit: (message: ChatMessage) => void
  onSaveEdit: (messageId: string, nextText: string) => void
  onCancelEdit: () => void
  onReplay: (action: 'regenerate' | 'retry', opts?: { translateStyle?: TranslateStyle }) => void
  onOpenExternal: (url: string) => void
  onPreviewImage: (image: MessageImage) => void
}) {
  const [copied, setCopied] = React.useState(false)
  const [quoteOpen, setQuoteOpen] = React.useState(false)
  const [editDraft, setEditDraft] = React.useState(message.text)
  const copyTimer = React.useRef<number>()

  const isEditing = editingMessageId === message.id

  React.useEffect(() => {
    if (isEditing) setEditDraft(message.text)
  }, [isEditing, message.text])

  React.useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const handleCopy = async () => {
    if (!message.text) return
    window.clearTimeout(copyTimer.current)
    try {
      await window.aia.copyText(message.text)
      setCopied(true)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore
    }
  }

  const isThinkingActive = Boolean(pending && message.reasoning && !message.text)
  const trimmedText = message.text.trim()
  const redundantSelectionText = Boolean(
    message.selection &&
      (!trimmedText ||
        trimmedText === (message.selection.label ?? '').trim() ||
        trimmedText === '讲懂这段选中文字' ||
        trimmedText === '翻译')
  )

  return (
    <article className={`turn ${message.role} ${skipEnterAnim ? 'turn-morph-in' : 'turn-enter'}`}>
      <div
        className={`message-bubble ${isEditing ? 'is-editing' : ''}`}
        ref={bubbleRef}
        onClick={(event) => {
          const anchor = (event.target as HTMLElement).closest('a')
          if (!anchor) return
          event.preventDefault()
          if (/^https?:\/\//i.test(anchor.href)) onOpenExternal(anchor.href)
        }}
      >
        {message.selection && (
          <div className={`selection-quote ${quoteOpen ? 'is-open' : ''}`}>
            <button
              type="button"
              className="selection-quote-trigger"
              aria-expanded={quoteOpen}
              onClick={() => setQuoteOpen((v) => !v)}
            >
              <span className="selection-quote-tag">
                <QuoteIcon size={11} />
                <span>{message.selection.label || '引用'}</span>
              </span>
              <span className="selection-quote-preview">{message.selection.text.replace(/\s+/g, ' ').trim()}</span>
              <ChevronDownIcon size={12} className="selection-quote-chevron" />
            </button>
            <div className="selection-quote-collapse">
              <div className="selection-quote-inner">
                <p className="selection-quote-full">{message.selection.text}</p>
              </div>
            </div>
          </div>
        )}

        {Boolean(message.images?.length) && (
          <div className="message-images">
            {message.images!.map((img, idx) => (
              <button
                key={`${idx}-${img.name}`}
                type="button"
                className="message-image-btn"
                title={`查看大图：${img.name}`}
                onClick={() => onPreviewImage(img)}
              >
                <img src={img.dataUrl} alt={img.name} loading="lazy" />
              </button>
            ))}
          </div>
        )}

        {message.role === 'user' ? (
          isEditing ? (
            <form
              className="edit-inline"
              onSubmit={(e) => {
                e.preventDefault()
                if (editDraft.trim()) onSaveEdit(message.id, editDraft.trim())
              }}
            >
              <textarea
                autoFocus
                value={editDraft}
                aria-label="编辑原消息"
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    onCancelEdit()
                  } else if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    e.nativeEvent.keyCode !== 229
                  ) {
                    e.preventDefault()
                    if (editDraft.trim()) onSaveEdit(message.id, editDraft.trim())
                  }
                }}
              />
              <div className="edit-inline-bar">
                <span className="edit-hint">Enter 发送 · Esc 取消</span>
                <button type="button" className="edit-btn" aria-label="取消编辑" onClick={onCancelEdit}>
                  <CloseIcon size={13} />
                </button>
                <button
                  type="submit"
                  className="edit-btn is-send"
                  aria-label="发送"
                  disabled={!editDraft.trim() || busy}
                >
                  <SendArrowIcon size={13} />
                </button>
              </div>
            </form>
          ) : (
            !redundantSelectionText &&
            message.text && (
              <div className="user-text">
                {MATH_HINT_RE.test(message.text) ? (
                  <React.Suspense
                    fallback={
                      <div className="md-root">
                        <p style={{ whiteSpace: 'pre-wrap' }}>{message.text}</p>
                      </div>
                    }
                  >
                    <LazyStreamingMarkdown text={message.text} streaming={false} />
                  </React.Suspense>
                ) : (
                  message.text
                )}
              </div>
            )
          )
        ) : (
          <>
            {Boolean(message.reasoning) && (
              <ThinkingBlock
                reasoning={message.reasoning!}
                durationMs={message.reasoningDurationMs}
                active={isThinkingActive}
              />
            )}

            {message.text ? (
              <React.Suspense
                fallback={
                  <div className="md-root">
                    <p style={{ whiteSpace: 'pre-wrap' }}>{message.text}</p>
                  </div>
                }
              >
                <LazyStreamingMarkdown text={message.text} streaming={pending} />
              </React.Suspense>
            ) : pending && !message.reasoning ? (
              <span className="ink-wave" aria-label="正在生成">
                <i />
                <i />
                <i />
              </span>
            ) : null}

            {message.fastTranslation && (
              <div className="fast-translate-ref">
                <span className="fast-translate-tag">快译参考</span>
                <span className="fast-translate-body">{message.fastTranslation}</span>
              </div>
            )}

            {Boolean(message.sources?.length) && (
              <CitationBar sources={message.sources!} onOpenExternal={onOpenExternal} />
            )}

            {message.status === 'stopped' && <span className="message-status-note">已停止生成</span>}
            {message.status === 'error' && (
              <div className="reply-error">
                <span className="reply-error-dot" aria-hidden="true" />
                <span>{message.error || '这条回复没有完成。'}</span>
                {isLatest && !busy && (
                  <button type="button" className="reply-error-retry" onClick={() => onReplay('retry')}>
                    <RefreshIcon size={12} />
                    重试
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {!pending && !isEditing && (
        <div
          className={`message-tools ${
            copied || (message.role === 'assistant' && isLatest && Boolean(message.translateStyle)) ? 'is-visible' : ''
          }`}
        >
          {message.role === 'assistant' && message.text && (
            <button
              type="button"
              className={`message-action ${copied ? 'is-copied' : ''}`}
              aria-label={copied ? '已复制' : '复制回复'}
              onClick={handleCopy}
            >
              {copied ? <CheckDrawIcon size={13} /> : <CopyIcon size={13} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
          )}

          {message.role === 'user' && !redundantSelectionText && message.text && (
            <button
              type="button"
              className="message-action"
              aria-label="就地编辑重发"
              disabled={busy}
              onClick={() => onStartEdit(message)}
            >
              <EditPencilIcon size={13} />
              <span>编辑</span>
            </button>
          )}

          {message.role === 'assistant' && isLatest && (
            <button
              type="button"
              className="message-action"
              aria-label={message.status === 'error' || message.status === 'stopped' ? '重试' : '重新生成'}
              disabled={busy}
              onClick={() => onReplay(message.status === 'error' || message.status === 'stopped' ? 'retry' : 'regenerate')}
            >
              <RefreshIcon size={13} />
              <span>{message.status === 'error' || message.status === 'stopped' ? '重试' : '重生成'}</span>
            </button>
          )}

          {message.role === 'assistant' && isLatest && message.translateStyle && (
            <span className="translate-style-switch" role="group" aria-label="切换翻译风格">
              {(['standard', 'academic'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  className={`translate-style-btn ${message.translateStyle === style ? 'is-active' : ''}`}
                  disabled={busy}
                  aria-pressed={message.translateStyle === style}
                  onClick={() => {
                    if (message.translateStyle !== style) {
                      onReplay('regenerate', { translateStyle: style })
                    }
                  }}
                >
                  {style === 'standard' ? '标准' : '学术'}
                </button>
              ))}
            </span>
          )}

          {!busy && isLastUser && isLatest && (
            <button
              type="button"
              className="message-action"
              aria-label="重新发送"
              onClick={() => onReplay('retry')}
            >
              <RefreshIcon size={13} />
              <span>重试</span>
            </button>
          )}

          {message.role === 'assistant' && message.model && (
            <span className="message-meta-model">{message.model}</span>
          )}
        </div>
      )}
    </article>
  )
})
