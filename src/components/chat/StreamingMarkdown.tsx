import React from 'react'
import 'katex/dist/katex.min.css'
import Markdown, { type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { ensureHighlightLanguage, highlightCode } from '../../lib/highlight'
import { normalizeMathDelimiters } from '../../lib/mathNormalize'
import { splitStreamingMarkdown } from '../../lib/streamMarkdown'
import { CheckDrawIcon, CopyIcon } from '../icons/Icons'

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function rehypeTagLatex() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (node.type === 'element' && node.tagName === 'code') {
        const classes = Array.isArray(node.properties?.className) ? (node.properties?.className as string[]) : []
        const isDisplay = classes.includes('math-display')
        const isInline = classes.includes('math-inline')
        if (!isDisplay && !isInline && classes.includes('language-math') && node.properties) {
          node.properties.className = classes.filter((c) => c !== 'language-math')
        }
        if (isDisplay || isInline) {
          const latex = (node.children ?? [])
            .filter((c) => c.type === 'text')
            .map((c) => c.value ?? '')
            .join('')
            .trim()
          if (latex) {
            node.properties = {
              ...node.properties,
              dataAiaLatex: latex,
              dataAiaDisplay: isDisplay ? 'true' : undefined
            }
          }
        }
      }
      node.children?.forEach(visit)
    }
    visit(tree)
  }
}

function rehypeAttachMathMeta() {
  return (tree: HastNode) => {
    const visit = (node: HastNode, parent?: HastNode) => {
      if (node.type === 'element' && node.properties?.dataAiaLatex && parent) {
        return
      }
      if (node.type === 'element' && Array.isArray(node.properties?.className)) {
        const classes = node.properties.className as string[]
        if (classes.includes('katex-display') || classes.includes('katex')) {
          const annotation = findAnnotation(node)
          if (annotation) {
            node.properties = {
              ...node.properties,
              dataAiaLatex: annotation,
              dataAiaDisplay: classes.includes('katex-display') ? 'true' : undefined
            }
            return
          }
        }
      }
      node.children?.forEach((child) => visit(child, node))
    }
    visit(tree)
  }
}

function findAnnotation(node: HastNode): string | undefined {
  if (node.type === 'element' && node.tagName === 'annotation') {
    return (node.children ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.value ?? '')
      .join('')
      .trim()
  }
  for (const child of node.children ?? []) {
    const found = findAnnotation(child)
    if (found) return found
  }
  return undefined
}

function CopyChip({ value, label, className }: { value: string; label: string; className?: string }) {
  const [state, setState] = React.useState<'' | 'ok' | 'error'>('')
  const timer = React.useRef<number>()

  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const onCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    window.clearTimeout(timer.current)
    try {
      await window.aia.copyText(value)
      setState('ok')
    } catch {
      setState('error')
    }
    timer.current = window.setTimeout(() => setState(''), 1500)
  }

  return (
    <button
      type="button"
      className={`aia-copy-chip ${className ?? ''}`}
      data-state={state}
      aria-label={label}
      title={state === 'ok' ? '已复制' : label}
      onClick={onCopy}
    >
      {state === 'ok' ? <CheckDrawIcon size={12} /> : <CopyIcon size={12} />}
      <span>{state === 'ok' ? '已复制' : label}</span>
    </button>
  )
}

function CodeBlock({
  node,
  children,
  ...rest
}: React.HTMLAttributes<HTMLPreElement> & { node?: HastNode }) {
  const codeNode = node?.children?.find((c) => c.type === 'element' && c.tagName === 'code')
  const classes = Array.isArray(codeNode?.properties?.className) ? (codeNode?.properties?.className as string[]) : []
  const langClass = classes.find((c) => c.startsWith('language-'))
  const lang = langClass ? langClass.replace(/^language-/, '') : 'text'
  const rawCode = codeNode
    ? (codeNode.children ?? [])
        .filter((c) => c.type === 'text')
        .map((c) => c.value ?? '')
        .join('')
        .replace(/\n$/, '')
    : ''

  const [hlVersion, setHlVersion] = React.useState(0)
  const highlighted = React.useMemo(() => highlightCode(rawCode, lang), [rawCode, lang, hlVersion])

  React.useEffect(() => {
    if (!codeNode || highlighted || lang === 'text') return undefined
    let active = true
    void ensureHighlightLanguage(lang).then((loaded) => {
      if (loaded && active) setHlVersion((v) => v + 1)
    })
    return () => {
      active = false
    }
  }, [codeNode, highlighted, lang])

  if (!codeNode) {
    return <pre {...rest}>{children}</pre>
  }

  return (
    <div className="aia-code-card">
      <div className="aia-code-header">
        <span className="aia-code-lang">{lang}</span>
        {rawCode && <CopyChip value={rawCode} label="复制代码" />}
      </div>
      {highlighted ? (
        <pre className="aia-code-pre">
          <code className={`hljs language-${lang}`} dangerouslySetInnerHTML={{ __html: highlighted }} />
        </pre>
      ) : (
        <pre className="aia-code-pre" {...rest}>
          {children}
        </pre>
      )}
    </div>
  )
}

function MathSpan({
  node,
  children,
  className,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement> & { node?: HastNode }) {
  const latex = typeof node?.properties?.dataAiaLatex === 'string' ? node.properties.dataAiaLatex : undefined
  const isDisplay = node?.properties?.dataAiaDisplay === 'true'
  if (!latex) {
    return (
      <span className={className} {...rest}>
        {children}
      </span>
    )
  }

  if (isDisplay) {
    return (
      <span className="aia-math-display-card">
        <span className={className} {...rest}>
          {children}
        </span>
        <CopyChip value={latex} label="复制 LaTeX" className="aia-math-copy-float" />
      </span>
    )
  }

  return (
    <span className="aia-math-inline-wrap">
      <span className={className} {...rest}>
        {children}
      </span>
      <CopyChip value={latex} label="LaTeX" className="aia-math-inline-copy" />
    </span>
  )
}

const markdownComponents: Components = {
  img: () => null,
  pre: CodeBlock as Components['pre'],
  span: MathSpan as Components['span']
}

const remarkPlugins = [remarkGfm, remarkMath]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rehypePlugins: any[] = [
  rehypeTagLatex,
  [rehypeKatex, { trust: false, strict: 'ignore', maxExpand: 500, maxSize: 20 }],
  rehypeAttachMathMeta
]

const MarkdownBlock = React.memo(function MarkdownBlock({
  source,
  showCaret
}: {
  source: string
  showCaret?: boolean
}) {
  const normalized = React.useMemo(() => normalizeMathDelimiters(source), [source])
  return (
    <div className="md-root">
      <Markdown
        skipHtml
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={markdownComponents}
      >
        {normalized}
      </Markdown>
      {showCaret && <span className="streaming-caret" aria-hidden="true" />}
    </div>
  )
})

export const StreamingMarkdown = React.memo(function StreamingMarkdown({
  text,
  streaming
}: {
  text: string
  streaming: boolean
}) {
  const [throttledText, setThrottledText] = React.useState(text)
  const lastUpdateRef = React.useRef(0)
  const timerRef = React.useRef<number>()

  React.useEffect(() => {
    if (!streaming) {
      window.clearTimeout(timerRef.current)
      setThrottledText(text)
      return
    }
    const elapsed = Date.now() - lastUpdateRef.current
    if (elapsed >= 48) {
      lastUpdateRef.current = Date.now()
      setThrottledText(text)
    } else {
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        lastUpdateRef.current = Date.now()
        setThrottledText(text)
      }, 48 - elapsed)
    }
    return () => window.clearTimeout(timerRef.current)
  }, [text, streaming])

  const { stableBlocks, activeBlock } = React.useMemo(
    () => splitStreamingMarkdown(throttledText, streaming),
    [throttledText, streaming]
  )

  return (
    <>
      {stableBlocks.map((block, index) => (
        <MarkdownBlock
          key={index}
          source={block}
          showCaret={streaming && !activeBlock && index === stableBlocks.length - 1}
        />
      ))}
      {activeBlock && <MarkdownBlock source={activeBlock} showCaret={streaming} />}
    </>
  )
})
