import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

interface MdNode {
  type: string
  value?: string
  position?: {
    start: { offset?: number }
    end: { offset?: number }
  }
  children?: MdNode[]
}

function convertPlainDelimiters(source: string): string {
  let output = ''
  let copiedThrough = 0
  let opening: { at: number; closing: ')' | ']' } | undefined

  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n' && opening?.closing === ')') {
      opening = undefined
    }
    if (source[i] !== '\\') continue
    const next = source[i + 1]
    if (next === '\\') {
      i++
      continue
    }
    if (next === '(' || next === '[') {
      if (!opening) opening = { at: i++, closing: next === '(' ? ')' : ']' }
      continue
    }
    if (!opening || next !== opening.closing) continue

    const body = source.slice(opening.at + 2, i).trim()
    if (!body || body.length > 20_000) {
      opening = undefined
      continue
    }
    output += source.slice(copiedThrough, opening.at)
    const dollarRuns = (body.match(/\$+/g) ?? []).map((run) => run.length + 1)
    if (next === ')') {
      const fence = '$'.repeat(Math.max(1, ...dollarRuns))
      output += `${fence}${body}${fence}`
    } else {
      const fence = '$'.repeat(Math.max(2, ...dollarRuns))
      output += `\n\n${fence}\n${body}\n${fence}\n\n`
    }
    copiedThrough = i + 2
    opening = undefined
    i++
  }

  return output + source.slice(copiedThrough)
}

export function normalizeMathDelimiters(source: string): string {
  if (!/\\[([]|\$\$/.test(source)) return source

  const ranges: Array<{ start: number; end: number; display?: string }> = []
  const visit = (node: MdNode): void => {
    if (
      ['code', 'inlineCode', 'math', 'inlineMath', 'html', 'link', 'definition', 'image', 'imageReference'].includes(
        node.type
      )
    ) {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start !== undefined && end !== undefined) {
        const original = source.slice(start, end)
        const lineStart = source.lastIndexOf('\n', start - 1) + 1
        const nextLine = source.indexOf('\n', end)
        const lineEnd = nextLine < 0 ? source.length : nextLine
        const standalone =
          /^[ ]{0,3}$/.test(source.slice(lineStart, start)) && /^[\t \r]*$/.test(source.slice(end, lineEnd))
        const display =
          node.type === 'inlineMath' && standalone && original.startsWith('$$') && !original.includes('\n')
            ? node.value
            : undefined
        ranges.push({ start, end, display })
      }
      return
    }
    node.children?.forEach(visit)
  }

  visit(parser.parse(source) as unknown as MdNode)

  let output = ''
  let through = 0
  for (const { start, end, display } of ranges) {
    const original = source.slice(start, end)
    const fence = display !== undefined ? /^\$+/.exec(original)?.[0] : undefined
    output +=
      convertPlainDelimiters(source.slice(through, start)) +
      (fence ? `\n${fence}\n${display}\n${fence}\n` : original)
    through = end
  }
  return output + convertPlainDelimiters(source.slice(through))
}
