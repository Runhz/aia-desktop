import './bridge'
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { SelectionPillInit } from '@shared/types'
import './styles/tokens.css'
import './styles/base.css'
import './styles/motion.css'

function applyPillTheme(theme: SelectionPillInit['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

function SelectionPillApp() {
  const [data, setData] = React.useState<SelectionPillInit | null>(null)

  React.useEffect(() => {
    return window.aiaPill.onInit((payload) => {
      applyPillTheme(payload.theme)
      setData(payload)
    })
  }, [])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void window.aiaPill.dismiss()
        return
      }
      const num = Number(e.key)
      if (data && num >= 1 && num <= data.actions.length) {
        e.preventDefault()
        void window.aiaPill.choose(data.actions[num - 1].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [data])

  if (!data) return null

  return (
    <div className="selection-pill-shell">
      <div className="selection-pill-bar" role="menu" aria-label="划词快捷动作">
        {data.actions.map((action, index) => (
          <button
            key={action.id}
            type="button"
            className="selection-pill-action"
            onClick={() => void window.aiaPill.choose(action.id)}
          >
            <span className="selection-pill-kbd">{index + 1}</span>
            <span>{action.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<SelectionPillApp />)
