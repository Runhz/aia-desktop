import React from 'react'
import type { SessionSummary } from '@shared/types'
import { CloseIcon, MoreHorizontalIcon, PinIcon, SearchIcon } from '../icons/Icons'

interface GroupBucket {
  label: string
  items: SessionSummary[]
}

function groupSessions(entries: SessionSummary[]): GroupBucket[] {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const sevenDaysAgo = startOfToday - 6 * 86_400_000

  const pinned: SessionSummary[] = []
  const today: SessionSummary[] = []
  const week: SessionSummary[] = []
  const older: SessionSummary[] = []

  for (const item of entries) {
    if (item.pinned) pinned.push(item)
    else if (item.updatedAt >= startOfToday) today.push(item)
    else if (item.updatedAt >= sevenDaysAgo) week.push(item)
    else older.push(item)
  }

  return [
    { label: '已置顶', items: pinned },
    { label: '今天', items: today },
    { label: '最近 7 天', items: week },
    { label: '更早', items: older }
  ].filter((g) => g.items.length > 0)
}

function kindLabel(kind: SessionSummary['kind']): string {
  if (kind === 'translate') return '译文'
  if (kind === 'explain') return '讲懂'
  if (kind === 'ask') return '随心问'
  if (kind === 'custom') return '划词'
  return '对话'
}

type HistoryFilter = 'all' | 'chat' | 'translate'

export function HistoryDrawer({
  open,
  entries,
  currentId,
  query,
  loading,
  busy,
  onQueryChange,
  onOpenSession,
  onRename,
  onPin,
  onRemove,
  onClose
}: {
  open: boolean
  entries: SessionSummary[]
  currentId?: string
  query: string
  loading: boolean
  busy: boolean
  onQueryChange: (q: string) => void
  onOpenSession: (id: string) => void
  onRename: (id: string, title: string) => Promise<boolean>
  onPin: (id: string, pinned: boolean) => Promise<boolean>
  onRemove: (entry: SessionSummary) => Promise<boolean>
  onClose: () => void
}) {
  const [menuId, setMenuId] = React.useState<string>()
  const [renameState, setRenameState] = React.useState<{ id: string; title: string }>()
  const [filter, setFilter] = React.useState<HistoryFilter>('all')
  const [activeIndex, setActiveIndex] = React.useState(0)
  const [rendered, setRendered] = React.useState(open)
  const [closing, setClosing] = React.useState(false)

  const filteredEntries = React.useMemo(() => {
    if (filter === 'chat') return entries.filter((item) => item.kind !== 'translate')
    if (filter === 'translate') return entries.filter((item) => item.kind === 'translate')
    return entries
  }, [entries, filter])

  React.useEffect(() => {
    setActiveIndex(0)
  }, [query, open, filter])

  React.useEffect(() => {
    if (open) {
      setRendered(true)
      setClosing(false)
      return undefined
    }
    if (!rendered) return undefined
    setClosing(true)
    const timer = window.setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  if (!rendered) return null

  const buckets = groupSessions(filteredEntries)

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (renameState) return
    if (e.key === 'ArrowDown' && filteredEntries.length) {
      e.preventDefault()
      setActiveIndex((i) => Math.min(filteredEntries.length - 1, i + 1))
    } else if (e.key === 'ArrowUp' && filteredEntries.length) {
      e.preventDefault()
      setActiveIndex((i) => Math.max(0, i - 1))
    } else if (
      e.key === 'Enter' &&
      filteredEntries[activeIndex] &&
      document.activeElement?.tagName !== 'BUTTON'
    ) {
      e.preventDefault()
      onOpenSession(filteredEntries[activeIndex].id)
    }
  }

  let flatCounter = 0

  return (
    <div className={`drawer-backdrop ${closing ? 'is-closing' : ''}`} onClick={onClose}>
      <aside
        className={`history-drawer ${closing ? 'is-closing' : ''}`}
        aria-label="聊天历史"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="drawer-header">
          <h2>历史对话</h2>
          <button type="button" className="icon-btn" aria-label="关闭历史" onClick={onClose}>
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="search-box">
          <SearchIcon size={14} />
          <input
            autoFocus
            value={query}
            maxLength={256}
            placeholder="搜索标题、正文或选区…"
            aria-label="搜索历史对话"
            onChange={(e) => {
              onQueryChange(e.target.value)
              setMenuId(undefined)
              setRenameState(undefined)
            }}
          />
        </div>

        <div className="history-filter-bar" role="tablist" aria-label="记录分类">
          {(
            [
              ['all', '全部'],
              ['chat', '对话'],
              ['translate', '译文']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`history-filter-btn ${filter === id ? 'is-active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="history-groups">
          {loading && !filteredEntries.length && (
            <div className="inline-status" role="status">
              正在读取历史记录…
            </div>
          )}
          {!loading && !filteredEntries.length && (
            <div className="inline-status">
              {query.trim() ? '没有找到匹配的记录。' : filter === 'translate' ? '还没有译文记录。' : '还没有历史对话。'}
            </div>
          )}

          {buckets.map((bucket) => (
            <section key={bucket.label}>
              <div className="history-group-label">{bucket.label}</div>
              {bucket.items.map((entry) => {
                const idx = flatCounter++
                const isSelected = filteredEntries[activeIndex]?.id === entry.id
                return (
                  <div
                    key={entry.id}
                    className={`history-row ${isSelected ? 'is-active' : ''}`}
                    style={{ '--stagger': idx } as React.CSSProperties}
                  >
                    <button
                      type="button"
                      className="history-row-btn"
                      aria-current={entry.id === currentId ? 'true' : undefined}
                      disabled={busy}
                      onClick={() => onOpenSession(entry.id)}
                    >
                      <span className="history-row-title">
                        {entry.pinned && <PinIcon size={12} />}
                        <span>{entry.title}</span>
                      </span>
                      <span className="history-row-meta">
                        {kindLabel(entry.kind)} · {new Date(entry.updatedAt).toLocaleDateString('zh-CN')}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="history-more-btn"
                      aria-label={`${entry.title}的操作`}
                      aria-expanded={menuId === entry.id}
                      disabled={busy}
                      onClick={() => {
                        setMenuId((prev) => (prev === entry.id ? undefined : entry.id))
                        setRenameState(undefined)
                      }}
                    >
                      <MoreHorizontalIcon size={15} />
                    </button>

                    {menuId === entry.id &&
                      (renameState?.id === entry.id ? (
                        <form
                          className="history-rename-form"
                          onSubmit={(e) => {
                            e.preventDefault()
                            const nextTitle = renameState.title.trim()
                            if (!nextTitle) return
                            void onRename(entry.id, nextTitle).then((ok) => {
                              if (ok) {
                                setRenameState(undefined)
                                setMenuId(undefined)
                              }
                            })
                          }}
                        >
                          <input
                            autoFocus
                            maxLength={80}
                            aria-label="新对话名称"
                            value={renameState.title}
                            onChange={(e) => setRenameState({ ...renameState, title: e.target.value })}
                          />
                          <button type="button" className="btn-secondary" onClick={() => setRenameState(undefined)}>
                            取消
                          </button>
                          <button
                            type="submit"
                            className="btn-primary"
                            disabled={busy || !renameState.title.trim()}
                          >
                            保存
                          </button>
                        </form>
                      ) : (
                        <div className="history-inline-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={busy}
                            onClick={() => setRenameState({ id: entry.id, title: entry.title })}
                          >
                            重命名
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={busy}
                            onClick={() => {
                              void onPin(entry.id, !entry.pinned).then((ok) => {
                                if (ok) setMenuId(undefined)
                              })
                            }}
                          >
                            {entry.pinned ? '取消置顶' : '置顶'}
                          </button>
                          <button
                            type="button"
                            className="btn-danger"
                            disabled={busy}
                            onClick={() => {
                              void onRemove(entry).then((ok) => {
                                if (ok) setMenuId(undefined)
                              })
                            }}
                          >
                            删除
                          </button>
                        </div>
                      ))}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      </aside>
    </div>
  )
}
