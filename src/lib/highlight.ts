import hljs from 'highlight.js/lib/core'
import type { LanguageFn } from 'highlight.js'

const LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageFn }>> = {
  bash: () => import('highlight.js/lib/languages/bash'),
  sh: () => import('highlight.js/lib/languages/bash'),
  shell: () => import('highlight.js/lib/languages/bash'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  css: () => import('highlight.js/lib/languages/css'),
  diff: () => import('highlight.js/lib/languages/diff'),
  go: () => import('highlight.js/lib/languages/go'),
  java: () => import('highlight.js/lib/languages/java'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  js: () => import('highlight.js/lib/languages/javascript'),
  jsx: () => import('highlight.js/lib/languages/javascript'),
  json: () => import('highlight.js/lib/languages/json'),
  latex: () => import('highlight.js/lib/languages/latex'),
  tex: () => import('highlight.js/lib/languages/latex'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  md: () => import('highlight.js/lib/languages/markdown'),
  matlab: () => import('highlight.js/lib/languages/matlab'),
  python: () => import('highlight.js/lib/languages/python'),
  py: () => import('highlight.js/lib/languages/python'),
  rust: () => import('highlight.js/lib/languages/rust'),
  rs: () => import('highlight.js/lib/languages/rust'),
  sql: () => import('highlight.js/lib/languages/sql'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  ts: () => import('highlight.js/lib/languages/typescript'),
  tsx: () => import('highlight.js/lib/languages/typescript'),
  html: () => import('highlight.js/lib/languages/xml'),
  xml: () => import('highlight.js/lib/languages/xml'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  yml: () => import('highlight.js/lib/languages/yaml')
}

const pendingLoads = new Map<string, Promise<boolean>>()

export function ensureHighlightLanguage(language?: string): Promise<boolean> {
  const lang = language?.trim().toLowerCase()
  if (!lang || !(lang in LANGUAGE_LOADERS)) return Promise.resolve(false)
  if (hljs.getLanguage(lang)) return Promise.resolve(true)
  const existing = pendingLoads.get(lang)
  if (existing) return existing
  const task = LANGUAGE_LOADERS[lang]()
    .then((mod) => {
      if (!hljs.getLanguage(lang)) {
        hljs.registerLanguage(lang, mod.default)
      }
      return true
    })
    .catch(() => false)
    .finally(() => pendingLoads.delete(lang))
  pendingLoads.set(lang, task)
  return task
}

export function highlightCode(code: string, language?: string): string | null {
  if (!code || code.length > 60_000) return null
  const lang = language?.trim().toLowerCase()
  try {
    if (lang && hljs.getLanguage(lang)) {
      return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
    }
    return null
  } catch {
    return null
  }
}
