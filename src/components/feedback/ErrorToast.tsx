import React from 'react'
import { CloseIcon } from '../icons/Icons'

export function ErrorToast({
  text,
  actionLabel,
  onAction,
  onClose,
  onHoverChange
}: {
  text: string
  actionLabel?: string
  onAction?: () => void
  onClose: () => void
  onHoverChange: (hover: boolean) => void
}) {
  return (
    <div
      className="toast-error"
      role="alert"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <span className="toast-dot" aria-hidden="true" />
      <span className="toast-text">{text}</span>
      {actionLabel && onAction && (
        <button type="button" className="toast-action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
      <button type="button" className="toast-close" aria-label="关闭" onClick={onClose}>
        <CloseIcon size={12} />
      </button>
    </div>
  )
}
