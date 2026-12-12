import assert from 'node:assert/strict'
import test from 'node:test'
import { docsContributionTarget, translateGoogleDoc, docsPlainTextExport } from './collaborationDocs.ts'
test('Docs translation retains headings, table text and explicit loss disclosure', () => {
  const result = translateGoogleDoc({ title: 'Research', body: { content: [
    { paragraph: { paragraphStyle: { namedStyleType: 'HEADING_2' }, elements: [{ textRun: { content: 'Finding\n' } }] } },
    { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'Cell\n' } }] } }] }] }] } },
    { paragraph: { elements: [{ inlineObjectElement: { inlineObjectId: 'image' } }] } },
  ] } })
  assert.match(result.markdown, /## Finding/)
  assert.match(result.markdown, /Cell/)
  assert.match(result.markdown, /omitted embedded object/)
  assert.ok(result.warnings.some(value => /table/i.test(value)))
  assert.ok(result.warnings.some(value => /comments/i.test(value)))
})
test('Docs nested tabs preserve text and reject unsupported shapes instead of silent success', () => {
  const result = translateGoogleDoc({ tabs: [{ documentTab: { body: { content: [{ paragraph: { elements: [{ textRun: { content: 'Arabic فارسی\n' } }] } }] } }, childTabs: [] }] })
  assert.match(result.markdown, /Arabic فارسی/)
  assert.throws(() => translateGoogleDoc({ body: { content: [{ surprise: 'content' }] } }), /Unsupported/)
  assert.throws(() => translateGoogleDoc({ body: { content: [] } }), /text/)
})
test('Docs export is an explicit bounded plain text copy and never treats Markdown as rich HTML', () => {
  const result = docsPlainTextExport('# Title\n<script>alert(1)</script>')
  assert.equal(result, '# Title\n<script>alert(1)</script>')
  assert.throws(() => docsPlainTextExport('x'.repeat(1_572_865)), /limit/)
})

test('Docs review handles empty and nested tabs without crossing document or revision identity', () => {
  const tab = (tabId: string, content: string) => ({
    tabId, documentTab: { body: { content: [{ paragraph: { elements: [{ textRun: { content } }] } }] } },
  })
  const document = { documentId: 'draft', revisionId: 'r1', tabs: [{ ...tab('one', '\n'), childTabs: [tab('two', 'مقدمه')] }] }
  assert.deepEqual(docsContributionTarget(document, 'draft').tabs.map(item => item.ending), ['\n', 'مقدمه'])
  assert.throws(() => docsContributionTarget(document, 'other'))
  assert.throws(() => docsContributionTarget({ ...document, revisionId: '' }, 'draft'))
  assert.throws(() => docsContributionTarget({ ...document, tabs: [...document.tabs, tab('two', 'copy')] }, 'draft'))
  assert.throws(() => translateGoogleDoc({ tabs: [tab('one', '\n')] }))
})
