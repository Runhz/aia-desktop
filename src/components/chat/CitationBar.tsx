import type { CitationSource } from '@shared/types'

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return '网页'
  }
}

export function CitationBar({
  sources,
  onOpenExternal
}: {
  sources: CitationSource[]
  onOpenExternal: (url: string) => void
}) {
  if (!sources.length) return null

  return (
    <div className="citations-bar" aria-label="参考来源">
      {sources.map((source, index) => (
        <a
          key={source.url}
          href={source.url}
          className="citation-pill"
          title={`${source.title}\n${source.url}`}
          onClick={(e) => {
            e.preventDefault()
            onOpenExternal(source.url)
          }}
        >
          <span className="citation-index">{index + 1}</span>
          <span className="citation-label">{source.title || hostOf(source.url)}</span>
        </a>
      ))}
    </div>
  )
}
