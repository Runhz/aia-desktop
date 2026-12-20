import React from 'react'
import { ChevronDownIcon, ThinkingSparkIcon } from '../icons/Icons'

export function ThinkingBlock({
  reasoning,
  durationMs,
  active
}: {
  reasoning: string
  durationMs?: number
  active: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const secondsText = durationMs ? `${(durationMs / 1000).toFixed(1)}s` : ''

  return (
    <div className={`thinking-block ${open ? 'is-open' : ''} ${active ? 'is-active' : ''}`}>
      <button
        type="button"
        className="thinking-trigger"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="thinking-orb">
          <ThinkingSparkIcon size={13} />
        </span>
        <span className="thinking-label">
          {active ? '深度思考中…' : secondsText ? `已深度思考 ${secondsText}` : '深度思考'}
        </span>
        <ChevronDownIcon size={13} className="thinking-chevron" />
      </button>
      <div className="thinking-collapse">
        <div className="thinking-inner">
          <div className="thinking-body">{reasoning}</div>
        </div>
      </div>
    </div>
  )
}
