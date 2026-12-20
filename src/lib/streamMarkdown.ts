export interface StreamingSplit {
  stableBlocks: string[]
  activeBlock: string
}

function isEscaped(line: string, index: number): boolean {
  let slashes = 0
  for (let i = index - 1; i >= 0 && line[i] === '\\'; i--) slashes++
  return slashes % 2 === 1
}

function balanceInlineMath(line: string): string {
  // Check trailing unclosed \(
  const lastOpenParen = line.lastIndexOf('\\(')
  const lastCloseParen = line.lastIndexOf('\\)')
  if (lastOpenParen >= 0 && lastOpenParen > lastCloseParen && !isEscaped(line, lastOpenParen)) {
    const inner = line.slice(lastOpenParen + 2)
    if (inner.trim()) return `${line}\\)`
    return line.slice(0, lastOpenParen)
  }

  // Count unescaped single $ outside $$ pairs
  let inSingle = false
  let lastOpenDollar = -1
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '$' || isEscaped(line, i)) continue
    if (line[i + 1] === '$') {
      i++
      continue
    }
    if (!inSingle) {
      // Avoid treating currency like "$100" without closing $ as math
      const nextChar = line[i + 1] ?? ''
      if (/\d/.test(nextChar) && !/[a-zA-Z\\^_{}=+\-*/()]/.test(line.slice(i + 1))) {
        continue
      }
      inSingle = true
      lastOpenDollar = i
    } else {
      inSingle = false
      lastOpenDollar = -1
    }
  }

  if (inSingle && lastOpenDollar >= 0) {
    const after = line.slice(lastOpenDollar + 1)
    if (/[a-zA-Z\\^_{}=+\-*/()]/.test(after) && after.trim().length > 0) {
      return `${line}$`
    }
  }
  return line
}

export function balanceStreamingTail(tail: string): string {
  if (!tail) return ''
  const lines = tail.split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let inDollarBlock = false
  let inBracketBlock = false

  for (const line of lines) {
    const trimmed = line.trimStart()
    if (!fenceChar) {
      const openMatch = /^(`{3,}|~{3,})/.exec(trimmed)
      if (openMatch && !inDollarBlock && !inBracketBlock) {
        fenceChar = openMatch[1][0] as '`' | '~'
        fenceLen = openMatch[1].length
        continue
      }
    } else {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`)
      if (closeRe.test(trimmed)) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    // Track block math $$ or \[ ... \]
    if (!inBracketBlock && /^\$\$/.test(trimmed)) {
      const stripped = trimmed.slice(2)
      const closesOnSameLine = /\$\$\s*$/.test(stripped)
      if (!closesOnSameLine) {
        inDollarBlock = !inDollarBlock
      }
      continue
    }
    if (!inDollarBlock) {
      if (!inBracketBlock && /^\\\[/.test(trimmed) && !/\\\]\s*$/.test(trimmed)) {
        inBracketBlock = true
        continue
      }
      if (inBracketBlock && /\\\]\s*$/.test(trimmed)) {
        inBracketBlock = false
        continue
      }
    }
  }

  let balanced = tail
  if (fenceChar) {
    balanced += `\n${fenceChar.repeat(fenceLen)}`
    return balanced
  }
  if (inDollarBlock) {
    balanced += '\n$$'
    return balanced
  }
  if (inBracketBlock) {
    balanced += '\n\\]'
    return balanced
  }

  // Balance inline math only on the last line
  const lastNl = balanced.lastIndexOf('\n')
  const head = lastNl >= 0 ? balanced.slice(0, lastNl + 1) : ''
  const lastLine = lastNl >= 0 ? balanced.slice(lastNl + 1) : balanced
  return head + balanceInlineMath(lastLine)
}

export function splitStreamingMarkdown(source: string, isStreaming: boolean): StreamingSplit {
  if (!source) return { stableBlocks: [], activeBlock: '' }
  if (!isStreaming) return { stableBlocks: [source], activeBlock: '' }

  const lines = source.split('\n')
  const stableBlocks: string[] = []
  let buffer: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let inDollarBlock = false
  let inBracketBlock = false

  const flushStable = () => {
    const chunk = buffer.join('\n').trim()
    if (chunk) stableBlocks.push(chunk)
    buffer = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trimStart()
    buffer.push(line)

    if (!fenceChar) {
      const openMatch = /^(`{3,}|~{3,})/.exec(trimmed)
      if (openMatch && !inDollarBlock && !inBracketBlock) {
        fenceChar = openMatch[1][0] as '`' | '~'
        fenceLen = openMatch[1].length
        continue
      }
    } else {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`)
      if (closeRe.test(trimmed)) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    if (!inBracketBlock && /^\$\$/.test(trimmed)) {
      const stripped = trimmed.slice(2)
      if (!/\$\$\s*$/.test(stripped)) {
        inDollarBlock = !inDollarBlock
      }
      continue
    }

    if (!inDollarBlock) {
      if (!inBracketBlock && /^\\\[/.test(trimmed) && !/\\\]\s*$/.test(trimmed)) {
        inBracketBlock = true
        continue
      }
      if (inBracketBlock && /\\\]\s*$/.test(trimmed)) {
        inBracketBlock = false
        continue
      }
    }

    // Only commit a stable block on a blank line outside all fences/math blocks,
    // and never commit the very last line while streaming.
    const isBlank = trimmed === ''
    const hasMore = i < lines.length - 1
    if (isBlank && hasMore && !fenceChar && !inDollarBlock && !inBracketBlock) {
      flushStable()
    }
  }

  const activeRaw = buffer.join('\n')
  return {
    stableBlocks,
    activeBlock: balanceStreamingTail(activeRaw)
  }
}
