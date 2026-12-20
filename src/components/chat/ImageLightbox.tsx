import React from 'react'
import type { MessageImage } from '@shared/types'
import { CloseIcon } from '../icons/Icons'

export function ImageLightbox({
  image,
  onClose
}: {
  image: MessageImage | null
  onClose: () => void
}) {
  React.useEffect(() => {
    if (!image) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [image, onClose])

  if (!image) return null

  return (
    <div className="lightbox-backdrop" role="dialog" aria-modal="true" aria-label="图片预览" onClick={onClose}>
      <div className="lightbox-frame" onClick={(e) => e.stopPropagation()}>
        <img src={image.dataUrl} alt={image.name} />
        <div className="lightbox-caption">
          <span>{image.name}</span>
          <button type="button" className="btn-secondary" onClick={onClose}>
            <CloseIcon size={13} />
            <span>关闭</span>
          </button>
        </div>
      </div>
    </div>
  )
}
