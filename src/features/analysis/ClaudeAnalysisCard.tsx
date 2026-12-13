import { MessageSquareText, Trash2 } from 'lucide-react'
import { useRemoveWithUndo } from '../../components/SwipeToDelete'
import { Button, Card } from '../../components/ui'
import { db } from '../../db/schema'
import type { ClaudeAnalysis } from '../../db/types'
import { formatDay, formatTime } from '../../lib/dates'
import { claudeBlocks, spans } from './claudeText'

function Rich({ text }: { text: string }) {
  return (
    <>
      {spans(text).map((span, i) =>
        span.bold ? (
          <strong key={i} className="font-semibold text-ink">
            {span.text}
          </strong>
        ) : (
          <span key={i}>{span.text}</span>
        ),
      )}
    </>
  )
}

/** The text of an analysis Claude saved through the connector, as paragraphs and lists. */
export function ClaudeAnalysisText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm text-ink-2">
      {claudeBlocks(text).map((block, i) =>
        block.kind === 'list' ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>
                <Rich text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="break-words">
            {block.lines.map((line, j) => (
              <span key={j}>
                {j > 0 && <br />}
                <Rich text={line} />
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  )
}

/** The analysis Claude wrote in a conversation and saved in the app (registrar_analise), with how to delete it. */
export function ClaudeAnalysisCard({ analysis }: { analysis: ClaudeAnalysis }) {
  const removeWithUndo = useRemoveWithUndo()
  return (
    <Card icon={MessageSquareText} tone="analysis" title="Análise do Claude">
      <p className="mb-2 text-xs text-muted first-letter:uppercase">
        {formatDay(analysis.id)} · salva às {formatTime(analysis.createdAt)}
      </p>
      <ClaudeAnalysisText text={analysis.text} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-xs text-muted">Escrita numa conversa com o Claude, pelo conector</span>
        <Button size="sm" variant="ghost" onClick={() => removeWithUndo(db.claudeAnalyses, analysis.id, 'Análise do Claude apagada')}>
          <Trash2 size={16} /> Apagar
        </Button>
      </div>
    </Card>
  )
}
