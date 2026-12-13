import { describe, expect, it } from 'vitest'
import { claudeBlocks, firstLine, spans } from './claudeText'

describe('the text of Claude’s analysis', () => {
  it('cuts paragraphs at blank lines and keeps lines of a paragraph together', () => {
    expect(claudeBlocks('Dia bom.\nDormiu bem.\n\n\nTreino leve.')).toEqual([
      { kind: 'paragraph', lines: ['Dia bom.', 'Dormiu bem.'] },
      { kind: 'paragraph', lines: ['Treino leve.'] },
    ])
  })

  it('makes a list of the lines that start with a dash, a star or a number', () => {
    expect(claudeBlocks('Para hoje:\n- Beber água\n* Dormir cedo\n\n1. Alongar\n2) Caminhar\r\nFim.')).toEqual([
      { kind: 'paragraph', lines: ['Para hoje:'] },
      { kind: 'list', items: ['Beber água', 'Dormir cedo'] },
      { kind: 'list', items: ['Alongar', 'Caminhar'] },
      { kind: 'paragraph', lines: ['Fim.'] },
    ])
  })

  it('drops the marks of a Markdown title and of bold in the first line', () => {
    expect(claudeBlocks('## Sono\nBom.')).toEqual([{ kind: 'paragraph', lines: ['Sono', 'Bom.'] }])
    expect(firstLine('\n\n**Recuperação** em dia.\nResto.')).toBe('Recuperação em dia. Resto.')
    expect(firstLine('- Só lista')).toBe('Só lista')
    expect(firstLine('  ')).toBe('')
  })

  it('finds the bold runs, leaving a lone pair of stars as written', () => {
    expect(spans('HRV **48 ms**, abaixo da **faixa**.')).toEqual([
      { text: 'HRV ', bold: false },
      { text: '48 ms', bold: true },
      { text: ', abaixo da ', bold: false },
      { text: 'faixa', bold: true },
      { text: '.', bold: false },
    ])
    expect(spans('2 ** 3')).toEqual([{ text: '2 ** 3', bold: false }])
  })
})
