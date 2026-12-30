import type { TextPromptRequest } from '../hooks/useTextPrompt.ts'

interface DraftRequest {
  mode: string
  path: string
  markdown: string
  endpoint: string
  model: string
  current(): boolean
  prompt(request: TextPromptRequest): Promise<string | null>
  send(prompt: string, markdown: string): Promise<string>
  propose(markdown: string, summary: string): Promise<{ ok: boolean } | null>
}

/** The request is scoped to the note and provider that the writer reviewed. */
export async function requestAiDraft(request: DraftRequest): Promise<boolean> {
  const { mode, path, markdown, endpoint, model, current } = request
  if (mode !== 'draft' && mode !== 'write-approved') {
    throw new Error('Draft proposals are disabled in MCP. No text was sent.')
  }
  const verifyTarget = () => {
    if (!current()) throw new Error('The note or provider changed. Request a new draft.')
  }
  verifyTarget()
  const origin = new URL(endpoint).origin
  const prompt = await request.prompt({
    title: 'Assistant draft',
    label: `Send your instructions and the entire note “${path}”, including unsaved edits, to ${origin} (${model}). What should change?`,
    defaultValue: '',
    submitLabel: 'Send for draft',
    helpTopic: 'ai',
  })
  if (!prompt?.trim()) return false
  verifyTarget()
  const result = await request.send(prompt, markdown)
  verifyTarget()
  if (typeof result !== 'string' || !result.trim()) throw new Error('The provider returned an empty draft.')
  const proposal = await request.propose(result, `AI draft: ${prompt}`)
  if (!proposal?.ok) throw new Error('Could not create a proposal. Check MCP access and the note revision.')
  return true
}
