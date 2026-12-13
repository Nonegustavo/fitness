// The text of an analysis Claude saved through the connector (ClaudeAnalysis), cut into what the
// screen shows: paragraphs, "- " lists and **bold**. Anything else stays as written.

export type ClaudeBlock = { kind: 'paragraph'; lines: string[] } | { kind: 'list'; items: string[] }

/** A run of text, bold or not. */
export interface Span {
  text: string
  bold: boolean
}

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/

/** Blank lines end a paragraph; lines that start with "- " (or "* ", "• ", "1. ") make a list. */
export function claudeBlocks(text: string): ClaudeBlock[] {
  const blocks: ClaudeBlock[] = []
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    const last = blocks.at(-1)
    if (!line) {
      if (last && !(last.kind === 'paragraph' && last.lines.length === 0)) blocks.push({ kind: 'paragraph', lines: [] })
      continue
    }
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, '')
      if (last?.kind === 'list') last.items.push(item)
      else if (last?.kind === 'paragraph' && last.lines.length === 0) blocks[blocks.length - 1] = { kind: 'list', items: [item] }
      else blocks.push({ kind: 'list', items: [item] })
      continue
    }
    // A title in Markdown ("## Sono") reads as a line of its own, without the marks.
    const plain = line.replace(/^#{1,6}\s+/, '')
    if (last?.kind === 'paragraph') last.lines.push(plain)
    else blocks.push({ kind: 'paragraph', lines: [plain] })
  }
  return blocks.filter((block) => (block.kind === 'paragraph' ? block.lines.length > 0 : block.items.length > 0))
}

/** "**sono**" as bold; a lone "**" stays as written. */
export function spans(text: string): Span[] {
  const parts = text.split(/\*\*(.+?)\*\*/g)
  return parts.flatMap((part, i) => (part ? [{ text: part, bold: i % 2 === 1 }] : []))
}

/** The first sentence or line, for a list of days: without the marks. */
export function firstLine(text: string): string {
  const [first] = claudeBlocks(text)
  const line = first ? (first.kind === 'paragraph' ? first.lines.join(' ') : first.items[0]) : ''
  return line.replace(/\*\*/g, '')
}
