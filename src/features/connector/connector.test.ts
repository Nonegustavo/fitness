import { describe, expect, it } from 'vitest'
import { connectorAddress, consentAddress, consentProblem, isClaude, redirectHost } from './connector'

describe('consentAddress', () => {
  it('moves the authorization from the query into the connector’s screen', () => {
    expect(consentAddress({ pathname: '/fitness/', search: '?authorization_id=ab-12' })).toBe(
      '/fitness/#/analise/conector?authorization_id=ab-12',
    )
    // An Authorization Path of /index.html.
    expect(consentAddress({ pathname: '/fitness/index.html', search: '?authorization_id=ab-12' })).toBe(
      '/fitness/index.html#/analise/conector?authorization_id=ab-12',
    )
  })

  it('keeps the rest of the query, and encodes the id', () => {
    expect(consentAddress({ pathname: '/fitness/', search: '?x=1&authorization_id=a%2Fb' })).toBe(
      '/fitness/?x=1#/analise/conector?authorization_id=a%2Fb',
    )
  })

  it('leaves every other address alone', () => {
    expect(consentAddress({ pathname: '/fitness/', search: '' })).toBeUndefined()
    expect(consentAddress({ pathname: '/fitness/', search: '?authorization_id=' })).toBeUndefined()
    expect(consentAddress({ pathname: '/fitness/', search: '?code=1' })).toBeUndefined()
  })
})

describe('the connector', () => {
  it('lives at the project’s mcp function', () => {
    expect(connectorAddress('https://ref.supabase.co/')).toBe('https://ref.supabase.co/functions/v1/mcp')
    expect(connectorAddress('https://ref.supabase.co')).toBe('https://ref.supabase.co/functions/v1/mcp')
  })

  it('knows Claude’s callback from any other', () => {
    expect(isClaude('https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(isClaude('https://claude.com/api/mcp/auth_callback')).toBe(true)
    expect(isClaude('https://app.claude.ai/callback')).toBe(true)
    expect(isClaude('http://claude.ai/api/mcp/auth_callback')).toBe(false)
    expect(isClaude('https://claude.ai.example.com/callback')).toBe(false)
    expect(isClaude('https://notclaude.ai/callback')).toBe(false)
    expect(isClaude('http://localhost:33418/callback')).toBe(false)
    expect(isClaude('nada')).toBe(false)
  })

  it('names where the answer goes', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai')
    expect(redirectHost('http://localhost:33418/callback')).toBe('localhost:33418')
  })

  it('says what went wrong with the answer', () => {
    expect(consentProblem(new Error('authorization not found')).message).toContain('expirou')
    expect(consentProblem(new Error('Failed to fetch')).message).toBe('Sem conexão com o servidor.')
    expect(consentProblem(new Error('request origin does not match site url')).message).toContain('Site URL')
    expect(consentProblem(new Error('boom'))).toEqual({ message: 'Não deu para responder ao Claude.', detail: 'boom' })
    expect(consentProblem(null).message).toBe('Não deu para responder ao Claude.')
  })
})
