import React from 'react'
import { flushSync } from 'react-dom'
import { watchInactivity } from './lib/idleMemory'
import { IMAGE_MIME_TYPES, MAX_IMAGES, MAX_IMAGE_BYTES } from '@shared/constants'
import type {
  AppConfig,
  AppPreferences,
  ChatMessage,
  ChatSession,
  MessageImage,
  ProviderProfileInput,
  SelectionPayload,
  SessionSummary,
  ThinkingLevel,
  TranslateStyle,
  WindowMode,
} from '@shared/types'
import { Composer } from './components/capsule/Composer'
import { BrandMark } from './components/icons/Icons'
import { Header } from './components/capsule/Header'
import { Conversation, type LaunchMotion } from './components/chat/Conversation'
import { preloadMarkdown } from './components/chat/MessageItem'
import { ErrorToast } from './components/feedback/ErrorToast'

const LazySettingsSheet = React.lazy(() =>
  import('./components/settings/SettingsSheet').then((m) => ({ default: m.SettingsSheet })),
)
const LazyHistoryDrawer = React.lazy(() =>
  import('./components/history/HistoryDrawer').then((m) => ({ default: m.HistoryDrawer })),
)

type MotionPhase = 'absorbing' | 'docking' | 'jelly-opening' | 'jelly-closing' | 'idle' | 'expanding' | 'collapsing' | 'widening' | 'narrowing'

const STAGE_W = 648
const SURFACE_W = { compact: 364, preview: 388, expanded: 452 } as const
const SURFACE_H = { expanded: 566 } as const
const leftOf = (w: number) => (STAGE_W - w) / 2

const systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function withStableKeys(prev: ChatMessage[], next: ChatMessage[]): ChatMessage[] {
  return next.map((m, i) => {
    const p = prev[i]
    return p && p.role === m.role ? { ...m, localKey: p.localKey ?? p.id } : m
  })
}

function formatError(error: unknown): string {
  return String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': Error:\s*/,
    '',
  )
}

function readImageFile(file: File): Promise<MessageImage> {
  if (
    !IMAGE_MIME_TYPES.includes(file.type as (typeof IMAGE_MIME_TYPES)[number]) ||
    !file.size ||
    file.size > MAX_IMAGE_BYTES
  ) {
    return Promise.reject(new Error('请选择不超过 6 MB 的 PNG、JPEG、WebP 或 GIF 图片。'))
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve({ name: file.name.slice(0, 120), mimeType: file.type, dataUrl: reader.result })
      } else {
        reject(new Error('无法读取此图片。'))
      }
    }
    reader.onerror = () => reject(new Error('无法读取此图片。'))
    reader.readAsDataURL(file)
  })
}

export function App() {
  const [expanded, setExpanded] = React.useState(false)
  const [primed, setPrimed] = React.useState(false)
  const primedOnce = React.useRef(false)
  const dockRun = React.useRef(0)
  const [wideMode, setWideMode] = React.useState(false)
  const [pinnedOnTop, setPinnedOnTop] = React.useState(false)
  const [phase, setPhase] = React.useState<MotionPhase>('docking')
  const [compactH, setCompactH] = React.useState(48)
  const [parked, setParked] = React.useState(false)
  const [idle, setIdle] = React.useState(!document.hasFocus())
  const [visible, setVisible] = React.useState(!document.hidden)
  const [systemReducedMotion, setSystemReducedMotion] = React.useState(systemMotion.matches)

  const [config, setConfig] = React.useState<AppConfig>()
  const [draft, setDraft] = React.useState('')
  const [images, setImages] = React.useState<MessageImage[]>([])
  const [selection, setSelection] = React.useState<SelectionPayload>()
  const [messages, setMessages] = React.useState<ChatMessage[]>([])
  const [sessionId, setSessionId] = React.useState<string>()
  const [sessionTitle, setSessionTitle] = React.useState<string>()
  const [sessionKind, setSessionKind] = React.useState<ChatSession['kind']>('chat')
  const [unreadSessionId, setUnreadSessionId] = React.useState<string>()
  const [editingMessageId, setEditingMessageId] = React.useState<string>()
  const [searchArmed, setSearchArmed] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [preparing, setPreparing] = React.useState(false)
  const [stageText, setStageText] = React.useState<string>()
  const [errorText, setErrorText] = React.useState('')
  const [toastHover, setToastHover] = React.useState(false)

  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [settingsRendered, setSettingsRendered] = React.useState(false)
  const [settingsClosing, setSettingsClosing] = React.useState(false)
  const [entries, setEntries] = React.useState<SessionSummary[]>([])
  const [historyQuery, setHistoryQuery] = React.useState('')
  const [historyLoading, setHistoryLoading] = React.useState(false)
  const [historyVersion, setHistoryVersion] = React.useState(0)
  const [undoItem, setUndoItem] = React.useState<{ token: string; expiresAt: number; title: string }>()

  const editorRef = React.useRef<HTMLTextAreaElement>(null)
  const inertCompactEditorRef = React.useRef<HTMLTextAreaElement>(null)
  const inertPanelEditorRef = React.useRef<HTMLTextAreaElement>(null)
  const compactRef = React.useRef<HTMLElement>(null)
  const requestRef = React.useRef<string>()
  const expandedRef = React.useRef(expanded)
  expandedRef.current = expanded
  const sessionRef = React.useRef(sessionId)
  sessionRef.current = sessionId
  const recentSessionRef = React.useRef<string>()
  const lastPromptRef = React.useRef<string>()
  const viewEpochRef = React.useRef(0)
  const launchRef = React.useRef<LaunchMotion>()
  const rafFrameRef = React.useRef<number>()
  const pendingDeltaRef = React.useRef<{
    requestId: string
    text?: string
    reasoning?: string
    translateStyle?: TranslateStyle
    fastTranslation?: string
  }>()
  const configRef = React.useRef(config)
  configRef.current = config
  const phaseTimerRef = React.useRef<number>()
  const wideModeRef = React.useRef(wideMode)
  wideModeRef.current = wideMode
  const pinnedRef = React.useRef(pinnedOnTop)
  pinnedRef.current = pinnedOnTop
  const collapsingRef = React.useRef(false)
  const [returning, setReturning] = React.useState(false)
  const passthroughRef = React.useRef<boolean>()
  const pointerRef = React.useRef<{ x: number; y: number }>()

  const reducedMotion = systemReducedMotion || Boolean(config?.reducedMotionOverride)
  const reducedMotionRef = React.useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion
  const hasCompactPreview = Boolean(images.length || selection)
  const hasCompactPreviewRef = React.useRef(hasCompactPreview)
  hasCompactPreviewRef.current = hasCompactPreview
  const desiredWindowMode: WindowMode = expanded
    ? wideMode
      ? 'wide'
      : 'expanded'
    : hasCompactPreview
      ? 'preview'
      : 'compact'

  const warmTimer = React.useRef<number>()
  const lastWarm = React.useRef(0)
  const warmupConnection = React.useCallback(() => {
    if (warmTimer.current !== undefined || Date.now() - lastWarm.current < 30000) return
    warmTimer.current = window.setTimeout(() => {
      warmTimer.current = undefined
      if (document.hidden || requestRef.current) return
      lastWarm.current = Date.now()
      void window.aia.warmup().catch(() => {})
    }, 520)
  }, [])
  React.useEffect(() => () => window.clearTimeout(warmTimer.current), [])
  const [origin, setOrigin] = React.useState<{ originX: number; originY: number }>()
  const detached = !!origin
  // Lay out the first empty panel off the click path. Use the real tree so
  // the first expansion reuses the measured text, controls and editor.
  React.useEffect(() => {
    if (expanded) {
      setPrimed(false)
      return
    }
    if (primedOnce.current || !visible || parked || detached || phase !== 'idle' || !config || messages.length || draft || selection || images.length) return
    const id = window.requestIdleCallback(() => {
      if (!expandedRef.current && !document.hidden) {
        primedOnce.current = true
        React.startTransition(() => setPrimed(true))
      }
    })
    return () => window.cancelIdleCallback(id)
  }, [expanded, visible, parked, detached, phase, !!config, messages.length, !!draft, !!selection, images.length])

  // Only the visible, settled desktop capsule may enter low-memory mode.
  const dockedIdleEligible = visible && !parked && !expanded && !detached && phase === 'idle' && !busy && !preparing
  React.useLayoutEffect(() => {
    if (!dockedIdleEligible) return
    return watchInactivity(12000, () => {
      if (expandedRef.current || requestRef.current || document.hidden) return false
      setPrimed(false)
      setEntries(prev => prev.length ? [] : prev)
      return true
    })
  }, [dockedIdleEligible])

  // Apply Light/Dark theme + codeTheme + reduced-motion attribute
  React.useEffect(() => {
    const applyTheme = () => {
      const mode = config?.theme ?? 'system'
      const dark = mode === 'dark' || (mode === 'system' && systemDark.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.documentElement.dataset.codeTheme = config?.codeTheme ?? 'paper'
      document.documentElement.dataset.reducedMotion = String(
        systemMotion.matches || Boolean(config?.reducedMotionOverride),
      )
    }
    applyTheme()
    const onDarkChange = () => applyTheme()
    const onMotionChange = () => {
      setSystemReducedMotion(systemMotion.matches)
      applyTheme()
    }
    systemDark.addEventListener('change', onDarkChange)
    systemMotion.addEventListener('change', onMotionChange)
    return () => {
      systemDark.removeEventListener('change', onDarkChange)
      systemMotion.removeEventListener('change', onMotionChange)
    }
  }, [config?.theme, config?.codeTheme, config?.reducedMotionOverride])

  // Focus/visibility tracking
  React.useEffect(() => {
    const onFocus = () => setIdle(false)
    const onBlur = () => setIdle(true)
    const onVis = () => setVisible(!document.hidden)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  // Initial config fetch
  React.useEffect(() => {
    void window.aia
      .getConfig()
      .then(setConfig)
      .catch(() => {})
  }, [])

  // Measure compact layer height cleanly inside .surface border for morph & toast placement
  React.useEffect(() => {
    const el = compactRef.current
    if (!el) return
    const measure = () => {
      if (!expandedRef.current) {
        const h = Math.max(48, el.offsetHeight + 2)
        if (h > 0) setCompactH(h)
      }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [expanded, phase])

  React.useEffect(() => () => window.clearTimeout(phaseTimerRef.current), [])
  React.useEffect(() => {
    if (phase !== 'docking' && phase !== 'absorbing') return
    const t = window.setTimeout(() => setPhase(p => p === phase ? 'idle' : p), phase === 'absorbing' ? 460 : 260)
    return () => window.clearTimeout(t)
  }, [phase])

  // Auto-dismiss error toast after 6s when not hovered
  React.useEffect(() => {
    if (!errorText) {
      setToastHover(false)
      return undefined
    }
    if (toastHover) return undefined
    const timer = window.setTimeout(() => setErrorText(''), 6000)
    return () => window.clearTimeout(timer)
  }, [errorText, toastHover])

  React.useEffect(() => {
    const painted = (mode: string) => requestAnimationFrame(() => requestAnimationFrame(() => {
      void window.aia.finishHandoff(mode).catch(() => {})
    }))
    const open = window.aia.onJelly((v) => {
      dockRun.current++
      window.clearTimeout(phaseTimerRef.current)
      collapsingRef.current = false
      expandedRef.current = true
      pinnedRef.current = true
      setParked(false)
      setWideMode(false)
      setReturning(false)
      setOrigin(v)
      setExpanded(true)
      setPinnedOnTop(true)
      setPhase(reducedMotionRef.current ? 'idle' : 'jelly-opening')
      painted('panel')
      phaseTimerRef.current = window.setTimeout(() => setPhase('idle'), 430)
    })
    const dock = window.aia.onDock((mode) => {
      if (mode === 'orb-hidden') {
        setParked(true)
        return
      }
      if (mode !== 'docked' && mode !== 'absorbing') return
      dockRun.current++
      setParked(false)
      if (mode === 'absorbing') painted(mode)
      window.clearTimeout(phaseTimerRef.current)
      collapsingRef.current = expandedRef.current = pinnedRef.current = false
      setReturning(false)
      setOrigin(undefined)
      setCompactH(48)
      setEditingMessageId(undefined)
      setSearchArmed(false)
      setErrorText('')
      launchRef.current = undefined
      if (sessionRef.current) recentSessionRef.current = sessionRef.current
      setExpanded(false)
      setPinnedOnTop(false)
      setWideMode(false)
      setPhase(mode === 'absorbing' && !reducedMotionRef.current ? 'absorbing' : 'idle')
      setSettingsOpen(false)
      setHistoryOpen(false)
    })
    return () => {
      open()
      dock()
    }
  }, [])

  // Layered Settings Overlay mount/unmount transitions
  React.useEffect(() => {
    if (settingsOpen) {
      setSettingsRendered(true)
      setSettingsClosing(false)
      return undefined
    }
    if (!settingsRendered) return undefined
    setSettingsClosing(true)
    const timer = window.setTimeout(() => {
      setSettingsRendered(false)
      setSettingsClosing(false)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [settingsOpen, settingsRendered])

  // Maintenance gate
  React.useEffect(() => {
    return window.aia.onMaintenanceCheck((nonce) => {
      const canQuit =
        !document.hasFocus() &&
        !draft.length &&
        !images.length &&
        !selection &&
        !editingMessageId &&
        !requestRef.current &&
        !settingsOpen &&
        !undoItem
      void window.aia.confirmMaintenance(nonce, canQuit).catch(() => {})
    })
  }, [draft.length, images.length, selection, editingMessageId, settingsOpen, undoItem])

  // Main stream subscription
  React.useEffect(() => {
    const off = window.aia.onStream((event) => {
      if (requestRef.current !== event.requestId) return
      if (event.type === 'status') {
        if (event.stage === 'searching') setStageText('正在调用 DeepSeek 官方搜索…')
        else if (event.stage === 'thinking') setStageText(undefined)
        else if (event.stage === 'answering') setStageText(undefined)
        return
      }
      if (event.type === 'delta') {
        if (!expandedRef.current) return
        pendingDeltaRef.current = {
          requestId: event.requestId,
          text: event.text,
          reasoning: event.reasoning,
          translateStyle: event.translateStyle,
          fastTranslation: event.fastTranslation,
        }
        if (rafFrameRef.current === undefined) {
          rafFrameRef.current = requestAnimationFrame(() => {
            rafFrameRef.current = undefined
            const delta = pendingDeltaRef.current
            pendingDeltaRef.current = undefined
            if (!delta || delta.requestId !== requestRef.current || !expandedRef.current) return
            setMessages((prev) =>
              prev.map((m) =>
                m.id === delta.requestId
                  ? {
                      ...m,
                      text: delta.text ?? m.text,
                      reasoning: delta.reasoning ?? m.reasoning,
                      translateStyle: delta.translateStyle ?? m.translateStyle,
                      fastTranslation: delta.fastTranslation ?? m.fastTranslation,
                    }
                  : m,
              ),
            )
          })
        }
        return
      }

      if (rafFrameRef.current !== undefined) cancelAnimationFrame(rafFrameRef.current)
      rafFrameRef.current = undefined
      pendingDeltaRef.current = undefined
      setStageText(undefined)
      sessionRef.current = event.sessionId
      setSessionId(event.sessionId)

      if (!expandedRef.current) {
        setUnreadSessionId(event.sessionId)
        if (event.type === 'error') setErrorText(event.text || '回复失败。')
        recentSessionRef.current = event.sessionId
        requestRef.current = undefined
        setBusy(false)
        setHistoryVersion((v) => v + 1)
        return
      }

      const epoch = viewEpochRef.current
      void window.aia
        .loadSession(event.sessionId)
        .then((saved) => {
          if (
            saved &&
            expandedRef.current &&
            epoch === viewEpochRef.current &&
            requestRef.current === event.requestId
          ) {
            setSessionTitle(saved.title)
            setMessages((prev) => withStableKeys(prev, saved.messages))
            const last = saved.messages.at(-1)
            if (event.type === 'error' && !(last?.role === 'assistant' && last.status === 'error')) {
              setErrorText(event.text || '回复失败。')
            }
          } else if (event.type === 'error') {
            setErrorText(event.text || '回复失败。')
          }
        })
        .catch((err) => setErrorText(event.type === 'error' ? event.text || formatError(err) : formatError(err)))
        .finally(() => {
          if (requestRef.current === event.requestId) {
            requestRef.current = undefined
            setBusy(false)
          }
          setHistoryVersion((v) => v + 1)
        })
    })
    return () => {
      off()
      if (rafFrameRef.current !== undefined) cancelAnimationFrame(rafFrameRef.current)
    }
  }, [])

  // History list loader
  React.useEffect(() => {
    if (!historyOpen || !expanded) return
    let valid = true
    setHistoryLoading(true)
    const timer = window.setTimeout(
      () => {
        void window.aia
          .listSessions(historyQuery.trim())
          .then((items) => {
            if (valid) setEntries(items)
          })
          .catch((err) => {
            if (valid) setErrorText(formatError(err))
          })
          .finally(() => {
            if (valid) setHistoryLoading(false)
          })
      },
      historyQuery.trim() ? 120 : 0,
    )
    return () => {
      valid = false
      window.clearTimeout(timer)
    }
  }, [historyOpen, expanded, historyQuery, historyVersion])

  // Undo toast expiry timer
  React.useEffect(() => {
    if (!undoItem) return
    const ms = Math.max(0, undoItem.expiresAt - Date.now())
    const timer = window.setTimeout(() => setUndoItem(undefined), ms)
    return () => window.clearTimeout(timer)
  }, [undoItem])

  const raisePanel = React.useCallback(
    (resuming = false) => {
      if (!expandedRef.current && !resuming && !requestRef.current && sessionRef.current) {
        recentSessionRef.current = sessionRef.current
        sessionRef.current = undefined
        setSessionId(undefined)
        setSessionTitle(undefined)
        setSessionKind('chat')
        setMessages([])
      }

      if (expandedRef.current && !collapsingRef.current) return
      dockRun.current++
      setReturning(false)

      window.clearTimeout(phaseTimerRef.current)
      collapsingRef.current = false
      expandedRef.current = true
      setParked(false)
      warmupConnection()
      void window.aia.windowMode(wideModeRef.current ? 'wide' : 'expanded').catch(() => {})
      setExpanded(true)

      if (reducedMotionRef.current) {
        setPhase('idle')
        return
      }

      setPhase('expanding')
      phaseTimerRef.current = window.setTimeout(() => setPhase('idle'), 400)
    },
    [warmupConnection],
  )

  const expandCapsule = React.useCallback(() => {
    const uid = unreadSessionId
    setUnreadSessionId(undefined)
    raisePanel(Boolean(uid))
    if (uid) void openSession(uid)
    window.setTimeout(() => editorRef.current?.focus({ preventScroll: true }), 80)
  }, [unreadSessionId, raisePanel])

  React.useEffect(() => window.aia.onExpandInPlace(expandCapsule), [expandCapsule])

  const resizing = React.useRef(false)
  const frameRef = React.useRef<HTMLElement>(null)
  const panelHome = React.useRef<DOMRect>()
  React.useLayoutEffect(() => {
    if (phase !== 'expanding' && phase !== 'collapsing') return
    const compact = inertCompactEditorRef.current
    const editor = editorRef.current
    if (!compact || !editor || reducedMotion) return
    const start = compact.getBoundingClientRect()
    const end = editor.getBoundingClientRect()
    // Move one visible editor between the two baselines, including multiline drafts.
    const offset = { transform: `translate3d(${start.left - end.left}px,${start.top - end.top + 2}px,0)`,
      clipPath: `inset(0px ${Math.max(0, end.width - start.width)}px ${Math.max(0, end.height - 29)}px 0px)` }
    const rest = { transform: 'translate3d(0,0,0)', clipPath: 'inset(0px 0px 0px 0px)' }
    const motion = editor.animate(phase === 'expanding' ? [offset, rest] : [rest, offset], {
      duration: returning ? 420 : phase === 'expanding' ? 380 : 330,
      easing: getComputedStyle(editor).getPropertyValue('--ease-morph').trim(),
      fill: 'both',
    })
    return () => motion.cancel()
  }, [phase, reducedMotion, returning])

  const changeScreen = React.useCallback(async (next: boolean) => {
    const frame = frameRef.current
    if (!frame || resizing.current || !expandedRef.current || collapsingRef.current) return false
    if (next === wideModeRef.current) return true
    resizing.current = true
    window.clearTimeout(phaseTimerRef.current)
    const animate = !reducedMotionRef.current
    const motions: Animation[] = []
    let boundsReady!: () => void
    const nativeResize = new Promise<void>(resolve => { boundsReady = resolve })
    const present = async () => {
      // A WebView resize event can precede the native controller bounds update.
      await nativeResize
      await new Promise<void>(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await window.aia.releaseCover().catch(() => {})
    }
    // One box drives the shell, title, conversation and composer. Never
    // horizontally scale text or animate controls against separate origins.
    const play = async () => {
      const old = panelHome.current
      if (!old) return
      const border = getComputedStyle(frame).getPropertyValue(frame.matches(':focus-within') ? '--border-strong' : '--border-subtle')
      const motion = frame.animate([
        { left: old.left + 'px', top: old.top + 'px', width: old.width + 'px',
          height: old.height + 'px', borderRadius: '22px', padding: '1px', outline: '1px solid ' + border, outlineOffset: '-1px' },
        { left: '0px', top: '0px', width: '100%', height: '100%', borderRadius: '0px', padding: '0px', outline: '1px solid transparent', outlineOffset: '-1px' }
      ], {
        duration: next ? 420 : 360, fill: 'both', direction: next ? 'normal' : 'reverse',
        easing: 'cubic-bezier(.34,0,.26,1)',
      })
      motions.push(motion)
      if (next) {
        motion.pause()
        motion.currentTime = 0
        await present()
        motion.play()
      }
      await motion.finished.catch(() => {})
    }
    let committed = false
    let playback: Promise<void> | undefined
    // Apply the new layout on the first native resize, before WebView paints it.
    const commit = () => {
      if (committed || !expandedRef.current) return
      committed = true
      wideModeRef.current = next
      flushSync(() => {
        setWideMode(next)
        setPhase(next && animate ? 'widening' : 'idle')
      })
      frame.style.removeProperty('opacity')
      if (next && animate) playback = play()
      else {
        motions.forEach(m => m.cancel())
        playback = present()
      }
    }
    try {
      if (next) {
        const { x, y } = await window.aia.screenOrigin()
        if (!expandedRef.current) return false
        panelHome.current = new DOMRect(x + leftOf(SURFACE_W.expanded),
          y + 628 - SURFACE_H.expanded, SURFACE_W.expanded, SURFACE_H.expanded)
      } else if (animate) {
        flushSync(() => setPhase('narrowing'))
        await play()
        if (!expandedRef.current) return false
      }
      // Resizing moves the old WebView texture to the monitor origin for a
      // compositor frame. Present a transparent texture before moving the HWND.
      const covered = await window.aia.prepareCover(next)
      if (!expandedRef.current) return false
      if (covered) {
        frame.style.opacity = '0'
        await new Promise<void>(resolve => requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      }
      window.addEventListener('resize', commit, { once: true })
      await window.aia.windowMode(next ? 'wide' : 'expanded')
      boundsReady()
      if (!committed) {
        // A resize can arrive after the IPC result on a busy desktop.
        for (let i = 0; i < 15 && !committed; i++) {
          await new Promise(resolve => window.setTimeout(resolve, 12))
        }
      }
      commit()
      await playback
      return expandedRef.current
    } catch (err) {
      setErrorText(formatError(err))
      return false
    } finally {
      boundsReady()
      motions.forEach(m => m.cancel())
      frame.style.removeProperty('opacity')
      if (!committed) void window.aia.releaseCover().catch(() => {})
      window.removeEventListener('resize', commit)
      resizing.current = false
      if (expandedRef.current) setPhase('idle')
    }
  }, [])
  const toggleWide = React.useCallback(() => {
    void changeScreen(!wideModeRef.current)
  }, [changeScreen])

  const returnToDock = React.useCallback(async () => {
    if (resizing.current || (wideModeRef.current && !await changeScreen(false))) return
    if (!expandedRef.current || collapsingRef.current) return
    const run = ++dockRun.current
    collapsingRef.current = true
    window.clearTimeout(phaseTimerRef.current)
    const animate = !reducedMotionRef.current
    try {
      // Commit both layers before moving the HWND. Otherwise the window can
      // already be travelling while the first compact layout is still pending.
      flushSync(() => {
        setSettingsOpen(false)
        setHistoryOpen(false)
        setReturning(true)
        setPhase('collapsing')
      })
      if (animate && frameRef.current) {
        const frame = frameRef.current
        const close = frame.querySelector('.panel-clip')?.getAnimations()
          .find(a => a instanceof CSSAnimation && a.animationName === 'aia-clip-close')
        if (close) {
          // One progress value for the editor, shell and desktop position.
          // Never replay a backlog of window moves after a busy UI frame.
          const motions = frame.getAnimations({ subtree: true }).filter(a => {
            const el = (a.effect as KeyframeEffect | null)?.target
            return el?.matches('.surface,.compact-layer,.panel-clip,.panel,.composer-input,.composer-toolbar,.composer-wrap,.attachments-strip')
              && a.effect!.getComputedTiming().endTime !== Infinity
          })
          for (const m of motions) { m.pause(); m.currentTime = 0 }
          try {
            let moving = await window.aia.dockFrame(0)
            const duration = Number(close.effect!.getComputedTiming().endTime)
            const started = performance.now()
            let last = started
            let elapsed = 0
            while (elapsed < duration && collapsingRef.current && !document.hidden) {
              // A hidden WebView can stop scheduling frames mid-transition.
              const now = await new Promise<number>(resolve => {
                const id = requestAnimationFrame(t => {
                  clearTimeout(fallback)
                  resolve(t)
                })
                const fallback = window.setTimeout(() => {
                  cancelAnimationFrame(id)
                  resolve(performance.now())
                }, 120)
              })
              if (!collapsingRef.current || dockRun.current !== run) return
              if (document.hidden || now - started > 900) break
              elapsed += Math.min(32, Math.max(0, now - last))
              last = now
              if (!elapsed) continue
              for (const m of motions) m.currentTime = elapsed
              if (moving) moving = await window.aia.dockFrame(Math.min(1, elapsed / duration))
            }
          } finally {
            for (const m of motions) {
              if (m.playState !== 'idle' && dockRun.current === run) m.finish()
            }
          }
        }
      }
      if (collapsingRef.current && dockRun.current === run) await window.aia.dockToBottom()
    } catch (err) {
      if (dockRun.current !== run) return
      setReturning(false)
      collapsingRef.current = false
      setPhase('idle')
      setErrorText(formatError(err))
    }
  }, [changeScreen])

  const collapse = React.useCallback(async () => {
    if (resizing.current || (wideModeRef.current && !await changeScreen(false))) return
    if (!expandedRef.current || collapsingRef.current || (origin && requestRef.current)) return
    if (sessionRef.current) recentSessionRef.current = sessionRef.current

    window.clearTimeout(phaseTimerRef.current)
    setHistoryOpen(false)
    setSettingsOpen(false)
    setEditingMessageId(undefined)
    setSearchArmed(false)
    launchRef.current = undefined
    setErrorText('')

    if (origin) {
      collapsingRef.current = true
      const ready = window.aia.prepareOrb().then(() => true, () => false)
      setPhase('jelly-closing')
      phaseTimerRef.current = window.setTimeout(async () => {
        try {
          if (!await ready) throw new Error('悬浮球未能加载')
          if (!collapsingRef.current) return
          await window.aia.collapseToOrb({ x: 98 + origin.originX, y: 62 + origin.originY })
          if (!collapsingRef.current) return
          expandedRef.current = false
          setParked(true)
          setExpanded(false)
        } catch (err) {
          setErrorText(formatError(err))
        } finally {
          if (collapsingRef.current) {
            collapsingRef.current = false
            setPhase('idle')
          }
        }
      }, reducedMotionRef.current ? 0 : 330)
      return
    }
    const finish = () => {
      void window.aia.windowMode(hasCompactPreviewRef.current ? 'preview' : 'compact').catch(() => {})
      collapsingRef.current = false
      expandedRef.current = false
      setExpanded(false)
      setPhase('idle')
      setMessages([])
    }

    if (reducedMotionRef.current) {
      finish()
      return
    }

    collapsingRef.current = true
    setPhase('collapsing')
    phaseTimerRef.current = window.setTimeout(finish, 345)
  }, [origin, changeScreen])

  const togglePinTop = React.useCallback(() => {
    const next = !pinnedRef.current
    pinnedRef.current = next
    setPinnedOnTop(next)
    void window.aia
      .setAlwaysOnTop(next)
      .then((actual) => {
        pinnedRef.current = actual
        setPinnedOnTop(actual)
      })
      .catch(() => {})
  }, [])

  React.useEffect(() => window.aia.onCollapse(collapse), [collapse])
  React.useEffect(
    () =>
      window.aia.onReveal(() => {
        passthroughRef.current = false
        editorRef.current?.focus({ preventScroll: true })
      }),
    [],
  )

  const addImages = React.useCallback(
    async (files: File[]) => {
      setErrorText('')
      if (!files.length) return
      if (files.length + images.length > MAX_IMAGES) {
        setErrorText(`一次最多添加 ${MAX_IMAGES} 张图片。`)
      }
      try {
        const loaded = await Promise.all(files.slice(0, Math.max(0, MAX_IMAGES - images.length)).map(readImageFile))
        setImages((prev) => [...prev, ...loaded].slice(0, MAX_IMAGES))
      } catch (err) {
        setErrorText(formatError(err))
      }
    },
    [images.length],
  )

  const sendMessage = React.useCallback(
    async (
      forcedSelection?: SelectionPayload,
      overrideText?: string,
      opts?: { forcedImages?: MessageImage[]; translateStyle?: TranslateStyle },
    ) => {
      if (requestRef.current) return
      const startingCompact = !expandedRef.current
      const citation = forcedSelection ?? selection
      const text = overrideText !== undefined ? overrideText.trim() : forcedSelection?.autoSend ? '' : draft.trim()
      const pictures = forcedSelection ? [] : (opts?.forcedImages ?? images)

      if (!text && !pictures.length && !citation?.autoSend) return

      preloadMarkdown()
      setErrorText('')
      setUnreadSessionId(undefined)
      if (text) lastPromptRef.current = text

      const isTranslate = citation?.action === 'translate' || Boolean(opts?.translateStyle)

      const rid = crypto.randomUUID()
      requestRef.current = rid
      setPreparing(true)
      setBusy(true)

      const bounds = editorRef.current?.getBoundingClientRect()
      if (bounds && (text || citation)) {
        launchRef.current = {
          requestId: rid,
          text: text || citation?.label || citation?.text || '',
          fromCompact: startingCompact,
          editorLeft: bounds.left,
          editorTop: bounds.top,
        }
      } else {
        launchRef.current = undefined
      }

      if (!forcedSelection && overrideText === undefined && !opts?.forcedImages) {
        setDraft('')
        setImages([])
      }
      raisePanel()
      setHistoryOpen(false)
      setSettingsOpen(false)
      setEditingMessageId(undefined)

      let epoch = viewEpochRef.current
      try {
        const activeCfg = config ?? (await window.aia.getConfig())
        setConfig(activeCfg)
        const activeProfile =
          activeCfg.profiles.find((p) => p.id === activeCfg.activeProfileId) ?? activeCfg.profiles[0]
        if (pictures.length && !activeProfile.supportsImages) {
          throw new Error('当前模型未开启图片支持，可在设置里勾选或切换视觉模型。')
        }

        const targetId = citation || opts?.forcedImages?.length || startingCompact ? undefined : sessionRef.current
        epoch = ++viewEpochRef.current
        const previous = targetId ? ((await window.aia.loadSession(targetId))?.messages ?? []) : []
        if (epoch !== viewEpochRef.current || requestRef.current !== rid) return

        const effectiveStyle = isTranslate
          ? (opts?.translateStyle ?? activeCfg.translateStyle ?? 'standard')
          : undefined
        if (!targetId) setSessionKind(isTranslate ? 'translate' : (citation?.action ?? 'chat'))

        const displayText = text || citation?.label || (citation?.action === 'explain' ? '讲懂这段选中文字' : '')
        if (expandedRef.current) {
          setMessages([
            ...previous,
            {
              id: `sent-${rid}`,
              localKey: `sent-${rid}`,
              role: 'user',
              text: displayText,
              images: pictures,
              selection: citation,
              translateStyle: effectiveStyle,
            },
            {
              id: rid,
              localKey: rid,
              role: 'assistant',
              text: '',
              translateStyle: effectiveStyle,
              model: activeProfile.model,
            },
          ])
        }

        const useOfficialSearch = activeCfg.hasSearchKey && searchArmed && !citation && !isTranslate
        if (useOfficialSearch && !text) throw new Error('请先输入要联网搜索的内容。')
        if (useOfficialSearch) setSearchArmed(false)

        const result = await window.aia.send({
          id: targetId,
          requestId: rid,
          text,
          images: pictures,
          selection: citation,
          useOfficialSearch,
          thinkingLevel: isTranslate ? 'off' : activeCfg.thinkingLevel,
          translateStyle: effectiveStyle,
        })

        if (epoch === viewEpochRef.current) {
          setSessionId(result.id)
          sessionRef.current = result.id
          setSessionTitle(result.title)
          setSessionKind(result.kind)
          setSelection(undefined)
        }
      } catch (err) {
        if (requestRef.current === rid) {
          requestRef.current = undefined
          setBusy(false)
        }
        if (epoch === viewEpochRef.current) {
          setMessages((prev) => prev.filter((m) => m.id !== `sent-${rid}` && m.id !== rid))
        }
        if (!forcedSelection && overrideText === undefined && !opts?.forcedImages) {
          setDraft((d) => d || text)
          setImages((imgs) => (imgs.length ? imgs : pictures))
        } else if (opts?.forcedImages?.length) {
          setImages((imgs) => (imgs.length ? imgs : opts.forcedImages!))
        }
        const msg = formatError(err)
        if (/API Key/.test(msg)) setSettingsOpen(true)
        setErrorText(msg)
      } finally {
        setPreparing(false)
      }
    },
    [config, draft, images, raisePanel, searchArmed, selection],
  )

  const replayMessage = React.useCallback(
    async (
      action: 'regenerate' | 'retry' | 'edit',
      editPayload?: { id: string; text: string },
      opts?: { translateStyle?: TranslateStyle },
    ) => {
      const id = sessionRef.current
      if (!id || requestRef.current) return
      preloadMarkdown()
      const rid = crypto.randomUUID()
      const epoch = ++viewEpochRef.current
      requestRef.current = rid
      setPreparing(true)
      setBusy(true)
      setErrorText('')

      let snapshot = messages
      try {
        if (!snapshot.length) snapshot = (await window.aia.loadSession(id))?.messages ?? []
        let prior = snapshot
        if (action === 'edit' && editPayload) {
          const idx = snapshot.findIndex((m) => m.id === editPayload.id && m.role === 'user')
          if (idx < 0) throw new Error('找不到要编辑的消息。')
          lastPromptRef.current = editPayload.text
          prior = [...snapshot.slice(0, idx), { ...snapshot[idx], text: editPayload.text }]
        } else if (snapshot.at(-1)?.role === 'assistant') {
          prior = snapshot.slice(0, -1)
        }

        const prevAssistant = snapshot.at(-1)?.role === 'assistant' ? snapshot.at(-1) : undefined
        const isTranslate =
          Boolean(opts?.translateStyle) ||
          sessionKind === 'translate' ||
          Boolean(prior.at(-1)?.translateStyle) ||
          Boolean(prevAssistant?.translateStyle)
        const nextStyle = isTranslate
          ? (opts?.translateStyle ??
            prior.at(-1)?.translateStyle ??
            prevAssistant?.translateStyle ??
            config?.translateStyle ??
            'standard')
          : undefined

        const activeProfile = config?.profiles.find((p) => p.id === config.activeProfileId)
        setMessages([
          ...prior,
          {
            id: rid,
            localKey: rid,
            role: 'assistant',
            text: '',
            translateStyle: nextStyle,
            fastTranslation: prevAssistant?.fastTranslation,
            model: activeProfile?.model,
          },
        ])
        setEditingMessageId(undefined)

        await window.aia.replay({
          id,
          requestId: rid,
          action,
          messageId: editPayload?.id,
          text: editPayload?.text,
          thinkingLevel: isTranslate ? 'off' : config?.thinkingLevel,
          translateStyle: opts?.translateStyle,
        })
      } catch (err) {
        if (requestRef.current === rid) {
          requestRef.current = undefined
          setBusy(false)
        }
        if (epoch === viewEpochRef.current) setMessages(snapshot)
        setErrorText(formatError(err))
      } finally {
        setPreparing(false)
      }
    },
    [config, messages, sessionKind],
  )

  const sendSelectionRef = React.useRef(sendMessage)
  sendSelectionRef.current = sendMessage
  React.useEffect(() => {
    return window.aia.onSelection((payload) => {
      passthroughRef.current = false
      setErrorText('')
      if (requestRef.current) {
        setErrorText('请先停止当前生成，再发起新的划词对话。')
        return
      }
      setSearchArmed(false)
      setSelection(payload)
      if (payload.autoSend) {
        void sendSelectionRef.current(payload)
      } else {
        editorRef.current?.focus({ preventScroll: true })
      }
    })
  }, [])

  React.useEffect(() => {
    return window.aia.onCapture((payload) => {
      passthroughRef.current = false
      setErrorText('')
      if (payload.action === 'ask') {
        setImages((prev) => {
          if (prev.length >= MAX_IMAGES) {
            setErrorText(`一次最多添加 ${MAX_IMAGES} 张图片。`)
            return prev
          }
          return [...prev, payload.image]
        })
        window.setTimeout(() => editorRef.current?.focus({ preventScroll: true }), 60)
        return
      }
      if (requestRef.current) {
        setErrorText('请先停止当前生成，再发起新的截图翻译。')
        return
      }
      setSearchArmed(false)
      void sendSelectionRef.current(undefined, '', {
        forcedImages: [payload.image],
        translateStyle: configRef.current?.translateStyle ?? 'standard',
      })
    })
  }, [])

  const openSession = React.useCallback(async (id: string) => {
    if (requestRef.current) return
    preloadMarkdown()
    const epoch = ++viewEpochRef.current
    try {
      const saved = await window.aia.loadSession(id)
      if (!saved || !expandedRef.current || epoch !== viewEpochRef.current) return
      setSessionId(id)
      sessionRef.current = id
      setSessionTitle(saved.title)
      setSessionKind(saved.kind)
      setUnreadSessionId(undefined)
      const prevPrompt = [...saved.messages].reverse().find((m) => m.role === 'user' && m.text.trim())?.text
      if (prevPrompt) lastPromptRef.current = prevPrompt
      setMessages(saved.messages)
      setSelection(undefined)
      setEditingMessageId(undefined)
      setErrorText('')
      setHistoryOpen(false)
      setHistoryQuery('')
      editorRef.current?.focus({ preventScroll: true })
    } catch (err) {
      setErrorText(formatError(err))
    }
  }, [])

  const newChat = React.useCallback(() => {
    if (requestRef.current) return
    viewEpochRef.current++
    setSessionId(undefined)
    sessionRef.current = undefined
    setSessionTitle(undefined)
    setSessionKind('chat')
    setUnreadSessionId(undefined)
    setMessages([])
    setDraft('')
    setImages([])
    setSelection(undefined)
    setEditingMessageId(undefined)
    setHistoryOpen(false)
    setSettingsOpen(false)
    setErrorText('')
    launchRef.current = undefined
    editorRef.current?.focus({ preventScroll: true })
  }, [])

  const handleSlashCommand = (cmd: string) => {
    setDraft('')
    if (cmd === '/clear') newChat()
    else if (cmd === '/wide') toggleWide()
    else if (cmd === '/history') setHistoryOpen((h) => !h)
    else if (cmd === '/settings') setSettingsOpen((s) => !s)
    else if (cmd === '/theme' && config) {
      const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
      void window.aia.savePreferences({ theme: nextTheme }).then(setConfig)
    }
  }

  // Global window keyboard shortcuts
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || returning || (origin && collapsingRef.current)) return
      if (e.key === 'Escape' && expanded) {
        e.preventDefault()
        if (editingMessageId) setEditingMessageId(undefined)
        else if (settingsOpen) setSettingsOpen(false)
        else if (historyOpen) {
          setHistoryOpen(false)
          setHistoryQuery('')
        } else if (wideModeRef.current) toggleWide()
        else if (busy && requestRef.current) {
          void window.aia.stop(requestRef.current).catch(() => {})
        } else collapse()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault()
        raisePanel()
        setSettingsOpen(false)
        setHistoryOpen((h) => !h)
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        raisePanel()
        setHistoryOpen(false)
        setSettingsOpen((s) => !s)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        raisePanel()
        newChat()
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault()
        if (expanded) toggleWide()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault()
        togglePinTop()
      } else if (!expandedRef.current && (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'y') {
        const prevId = recentSessionRef.current
        if (prevId) {
          e.preventDefault()
          raisePanel(true)
          void openSession(prevId)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    expanded,
    returning,
    origin,
    busy,
    settingsOpen,
    historyOpen,
    editingMessageId,
    collapse,
    raisePanel,
    toggleWide,
    togglePinTop,
    newChat,
    openSession,
  ])

  const surfaceExpanded = expanded && phase !== 'collapsing'
  const compactW = SURFACE_W[hasCompactPreview ? 'preview' : 'compact']
  const panelW = SURFACE_W.expanded
  const panelH = SURFACE_H.expanded
  const surfaceW = surfaceExpanded ? panelW : compactW
  const surfaceH = surfaceExpanded ? panelH : compactH
  // Keep the native clip open until the animated shell settles.
  const morphMs = reducedMotion ? 0 : returning ? 420 : phase === 'expanding' ? 380 : phase === 'collapsing' ? 330
    : 0
  React.useLayoutEffect(() => {
    const toast = document.querySelector('.toast-error')
    const send = () => void window.aia.updateHitRect({
      rect: { x: leftOf(surfaceW), y: 640 - 12 - surfaceH, width: surfaceW, height: surfaceH },
      duration: morphMs,
      toast: toast?.getBoundingClientRect().toJSON(),
    })
    send()
    if (!toast) return
    const observer = new ResizeObserver(send)
    observer.observe(toast)
    return () => observer.disconnect()
  }, [surfaceW, surfaceH, morphMs, returning, errorText, visible])
  const surfaceClass = surfaceExpanded ? 'is-panel' : hasCompactPreview ? 'is-preview' : 'is-compact'
  const panelClipVars = {
    left: leftOf(panelW) + 1,
    width: panelW - 2,
    height: panelH - 2,
    '--clip-top': `${Math.max(0, panelH - compactH)}px`,
    '--clip-side': `${Math.max(0, (panelW - compactW) / 2)}px`,
    '--clip-r': `${hasCompactPreview ? 21 : 23}px`,
  } as React.CSSProperties

  const dragHandlers = {
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault()
    },
    onDrop: (e: React.DragEvent) => {
      if (e.dataTransfer.files.length) {
        e.preventDefault()
        void addImages([...e.dataTransfer.files])
      }
    },
  }

  const errorAction = /API Key/.test(errorText)
    ? {
        label: '设置',
        onClick: () => {
          raisePanel()
          setSettingsOpen(true)
        },
      }
    : undefined

  return (
    <main
      ref={frameRef}
      style={
        origin
          ? ({
              '--jelly-ox': origin.originX + 'px',
              '--jelly-oy': origin.originY + 'px',
            } as React.CSSProperties)
          : undefined
      }
      className={`outer ${parked ? 'is-parked' : ''} ${wideMode ? 'is-fullscreen' : ''} ${expanded ? 'is-expanded' : 'is-compact'} ${
        hasCompactPreview && !expanded ? 'is-preview' : ''
      } phase-${phase} ${returning ? 'is-returning' : ''} ${idle ? 'is-idle' : ''} ${visible ? 'is-visible' : ''}`}
    >
      {/* Persistent Liquid Morph Container Shell */}
      <div
        className={`surface ${surfaceClass}`}
        aria-hidden="true"
        style={{ left: leftOf(surfaceW), width: surfaceW, height: surfaceH }}
        {...dragHandlers}
      />

      {(phase === 'jelly-opening' || phase === 'jelly-closing') && (
        <span className="handoff-mark" aria-hidden="true"><BrandMark size={24} /></span>
      )}

      {/* Compact/Preview Floating Capsule Overlay */}
      {(!expanded || phase === 'expanding' || phase === 'collapsing') && (
        <section
          ref={compactRef}
          className="compact-layer"
          aria-label="素问"
          style={{ left: leftOf(compactW) + 1, width: compactW - 2,
            '--mark-travel': (compactW / 2 - 24) + 'px' } as React.CSSProperties}
          {...dragHandlers}
        >
          <Composer
            expanded={false}
            draft={draft}
            images={images}
            selection={selection}
            config={config}
            busy={busy}
            preparing={preparing}
            searchArmed={searchArmed}
            settingsOpen={settingsOpen}
            historyOpen={historyOpen}
            unreadReply={Boolean(unreadSessionId)}
            editorRef={!expanded ? editorRef : inertCompactEditorRef}
            onDraftChange={setDraft}
            onSend={() => void sendMessage()}
            onStop={() => {
              if (requestRef.current) void window.aia.stop(requestRef.current).catch(() => {})
            }}
            onAddImages={(files) => void addImages(files)}
            onRemoveImage={(idx) => setImages((prev) => prev.filter((_, i) => i !== idx))}
            onClearSelection={() => setSelection(undefined)}
            onToggleSearch={() => setSearchArmed((s) => !s)}
            onCycleThinking={(next: ThinkingLevel) => {
              void window.aia.savePreferences({ thinkingLevel: next }).then(setConfig)
            }}
            onSelectProfileAndModel={async (profileId, model) => {
              try {
                setConfig(await window.aia.selectProfile(profileId, model))
                return true
              } catch (err) {
                setErrorText(formatError(err))
                return false
              }
            }}
            onFetchModels={(profileId, baseUrl) => window.aia.listModels({ profileId, baseUrl })}
            onSlashCommand={handleSlashCommand}
            onExpand={expandCapsule}
            onWarmHover={warmupConnection}
            onRecallLastPrompt={() => lastPromptRef.current}
          />
        </section>
      )}

      {/* Expanded/Wide Lockstep Clipped Panel Overlay (all 4 corners permanently rounded) */}
      {(expanded || phase === 'collapsing' || (primed && !parked && !messages.length && !draft && !selection && !images.length)) && (
        <section className="panel-clip" aria-label="素问" aria-hidden={!expanded || undefined}
          style={expanded ? panelClipVars : { ...panelClipVars, visibility: 'hidden', pointerEvents: 'none' }} {...dragHandlers}>
          <div className="panel-fade">
            <section className="panel">
              <Header
                detached={detached}
                onDock={returnToDock}
                windowMode={desiredWindowMode}
                historyOpen={historyOpen}
                settingsOpen={settingsOpen}
                busy={busy}
                sessionTitle={sessionTitle}
                pinnedOnTop={pinnedOnTop}
                onNewChat={newChat}
                onToggleHistory={() => {
                  setSettingsOpen(false)
                  setHistoryOpen((h) => !h)
                }}
                onToggleWide={toggleWide}
                onTogglePinTop={togglePinTop}
                onRenameTitle={
                  sessionId
                    ? async (nextTitle: string) => {
                        try {
                          const updated = await window.aia.renameSession(sessionId, nextTitle)
                          setSessionTitle(updated.title)
                          setHistoryVersion((v) => v + 1)
                          return true
                        } catch (err) {
                          setErrorText(formatError(err))
                          return false
                        }
                      }
                    : undefined
                }
                onToggleSettings={() => {
                  setHistoryOpen(false)
                  setSettingsOpen((s) => !s)
                }}
                onCollapse={collapse}
              />

              <div className="panel-stage">
                <Conversation
                  messages={messages}
                  busy={busy}
                  stageText={stageText}
                  launch={launchRef.current}
                  reducedMotion={reducedMotion}
                  receded={historyOpen || (settingsRendered && !settingsClosing)}
                  editingMessageId={editingMessageId}
                  onStartEdit={(m) => setEditingMessageId(m.id)}
                  onSaveEdit={(id, text) => void replayMessage('edit', { id, text })}
                  onCancelEdit={() => setEditingMessageId(undefined)}
                  onReplay={(action, opts) => void replayMessage(action, undefined, opts)}
                  onOpenExternal={(url) => void window.aia.openExternal(url)}
                  onPickStarter={(prompt) => {
                    if (prompt.endsWith('\n')) {
                      setDraft(prompt)
                      editorRef.current?.focus()
                    } else {
                      void sendMessage(undefined, prompt)
                    }
                  }}
                />

                {errorText && expanded && phase !== 'collapsing' && (
                  <div className="toast-layer is-in-panel">
                    <ErrorToast
                      text={errorText}
                      actionLabel={errorAction?.label}
                      onAction={errorAction?.onClick}
                      onClose={() => {
                        setErrorText('')
                        setToastHover(false)
                      }}
                      onHoverChange={setToastHover}
                    />
                  </div>
                )}

                {settingsRendered && config && (
                  <div className={`settings-overlay ${settingsClosing ? 'is-closing' : ''}`}>
                    <React.Suspense fallback={null}>
                      <LazySettingsSheet
                        config={config}
                        onSaveProfile={async (input: ProviderProfileInput) =>
                          setConfig(await window.aia.saveProfile(input))
                        }
                        onDeleteProfile={async (id: string) => setConfig(await window.aia.deleteProfile(id))}
                        onSelectProfile={async (id: string) => setConfig(await window.aia.selectProfile(id))}
                        onSavePreferences={async (prefs: Partial<AppPreferences>) =>
                          setConfig(await window.aia.savePreferences(prefs))
                        }
                        onSaveSearchKey={async (input) => setConfig(await window.aia.saveSearchKey(input))}
                        onTestConnection={(input) => window.aia.testConnection(input)}
                        onListModels={(input) => window.aia.listModels(input)}
                        onImportLegacy={async () => {
                          const res = await window.aia.importLegacy()
                          setConfig(await window.aia.getConfig())
                          setHistoryVersion((v) => v + 1)
                          return res
                        }}
                        onClose={() => setSettingsOpen(false)}
                      />
                    </React.Suspense>
                  </div>
                )}
              </div>

              {historyOpen && (
                <React.Suspense fallback={null}>
                  <LazyHistoryDrawer
                    open={historyOpen}
                    entries={entries}
                    currentId={sessionId}
                    query={historyQuery}
                    loading={historyLoading}
                    busy={busy}
                    onQueryChange={setHistoryQuery}
                    onOpenSession={(id) => void openSession(id)}
                    onRename={async (id, title) => {
                      try {
                        const updated = await window.aia.renameSession(id, title)
                        if (sessionRef.current === id) setSessionTitle(updated.title)
                        setHistoryVersion((v) => v + 1)
                        return true
                      } catch (err) {
                        setErrorText(formatError(err))
                        return false
                      }
                    }}
                    onPin={async (id, pinned) => {
                      try {
                        await window.aia.pinSession(id, pinned)
                        setHistoryVersion((v) => v + 1)
                        return true
                      } catch (err) {
                        setErrorText(formatError(err))
                        return false
                      }
                    }}
                    onRemove={async (entry) => {
                      try {
                        const res = await window.aia.removeSession(entry.id)
                        setUndoItem({ ...res, title: entry.title })
                        setEntries((prev) => prev.filter((item) => item.id !== entry.id))
                        if (sessionRef.current === entry.id) newChat()
                        setHistoryVersion((v) => v + 1)
                        return true
                      } catch (err) {
                        setErrorText(formatError(err))
                        return false
                      }
                    }}
                    onClose={() => setHistoryOpen(false)}
                  />
                </React.Suspense>
              )}

              {undoItem && (
                <div className="undo-toast" role="status">
                  <span>已删除「{undoItem.title}」</span>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      const token = undoItem.token
                      setUndoItem(undefined)
                      void window.aia
                        .undoRemove(token)
                        .then(() => setHistoryVersion((v) => v + 1))
                        .catch((err) => setErrorText(formatError(err)))
                    }}
                  >
                    撤销
                  </button>
                  <div className="undo-progress" key={undoItem.token} />
                </div>
              )}
            </section>

            <Composer
              expanded={true}
              draft={draft}
              images={images}
              selection={selection}
              config={config}
              busy={busy}
              preparing={preparing}
              searchArmed={searchArmed}
              settingsOpen={settingsOpen}
              historyOpen={historyOpen}
              editorRef={expanded ? editorRef : inertPanelEditorRef}
              onDraftChange={setDraft}
              onSend={() => void sendMessage()}
              onStop={() => {
                if (requestRef.current) void window.aia.stop(requestRef.current).catch(() => {})
              }}
              onAddImages={(files) => void addImages(files)}
              onRemoveImage={(idx) => setImages((prev) => prev.filter((_, i) => i !== idx))}
              onClearSelection={() => setSelection(undefined)}
              onToggleSearch={() => setSearchArmed((s) => !s)}
              onCycleThinking={(next: ThinkingLevel) => {
                void window.aia.savePreferences({ thinkingLevel: next }).then(setConfig)
              }}
              onSelectProfileAndModel={async (profileId, model) => {
                try {
                  setConfig(await window.aia.selectProfile(profileId, model))
                  return true
                } catch (err) {
                  setErrorText(formatError(err))
                  return false
                }
              }}
              onFetchModels={(profileId, baseUrl) => window.aia.listModels({ profileId, baseUrl })}
              onSlashCommand={handleSlashCommand}
              onExpand={() => {}}
              onWarmHover={warmupConnection}
              onRecallLastPrompt={() => lastPromptRef.current}
            />
          </div>
        </section>
      )}

      {errorText && (!expanded || phase === 'collapsing') && (
        <div className="toast-layer" style={{ bottom: 12 + compactH + 10 }}>
          <ErrorToast
            text={errorText}
            actionLabel={errorAction?.label}
            onAction={errorAction?.onClick}
            onClose={() => {
              setErrorText('')
              setToastHover(false)
            }}
            onHoverChange={setToastHover}
          />
        </div>
      )}
    </main>
  )
}
