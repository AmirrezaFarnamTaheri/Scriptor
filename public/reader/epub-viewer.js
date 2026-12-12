const params = new URLSearchParams(location.search)
const MAX_ANNOTATIONS = 5_000
const configuredParentOrigin = params.get('parentOrigin')
let parentOrigin = null
try { parentOrigin = configuredParentOrigin ? new URL(configuredParentOrigin).origin : null } catch { parentOrigin = null }

const status = document.getElementById('status')
let book = null
let rendition = null
const annotations = new Map()

function post(message) {
  if (parentOrigin) parent.postMessage(message, parentOrigin)
}

function fail(message) {
  status.textContent = message
  post({ type: 'ERROR', message })
}

function hardenContents(contents) {
  const document = contents?.document
  const frame = document?.defaultView?.frameElement
  if (frame instanceof HTMLIFrameElement) frame.setAttribute('sandbox', 'allow-same-origin')

  // epub.js renders publication chapters in nested documents. Unstyled EPUB
  // content otherwise keeps the browser's black default text while the
  // reader canvas is dark, producing unreadable black-on-navy pages.
  // Establish a deterministic reader canvas at the document boundary while
  // leaving authored typography/layout rules intact.
  if (document?.head && !document.head.querySelector('style[data-scriptor-reader-theme]')) {
    const style = document.createElement('style')
    style.dataset.scriptorReaderTheme = 'true'
    style.textContent = `
      :root { color-scheme: dark; }
      html, body {
        background: #111827 !important;
        color: #e2e8f0 !important;
      }
      a { color: #67e8f9; }
    `
    document.head.appendChild(style)
  }

  document?.addEventListener('keydown', handleReaderKeydown)
  document?.addEventListener('click', (event) => {
    const link = event.target?.closest?.('a[href]')
    if (!link) return
    const href = link.getAttribute('href') || ''
    if (/^(?:https?:|javascript:|data:)/i.test(href)) event.preventDefault()
  }, true)
}

if (!parentOrigin) {
  fail('Reader parent origin is missing or invalid')
} else if (typeof window.ePub !== 'function') {
  fail('Local EPUB renderer failed to load')
} else {
  post({ type: 'READY' })
}

async function loadDocument(bytes) {
  if (book) book.destroy()
  status.textContent = 'Loading EPUB…'
  annotations.clear()
  try {
    book = window.ePub(bytes.buffer ?? bytes)
    rendition = book.renderTo('epub-area', {
      width: '100%',
      height: '100%',
      flow: 'paginated',
      allowScriptedContent: false,
    })
    rendition.hooks?.content?.register(hardenContents)
    rendition.on('relocated', postPosition)
    await rendition.display()
    status.remove()
    postPosition(await rendition.currentLocation())
    post({ type: 'LOADED' })
    rendition.on('selected', (cfiRange, contents) => {
      const quote = contents.window.getSelection()?.toString().trim() ?? ''
      if (!quote) return post({ type: 'SELECTION_CLEAR' })
      post({ type: 'SELECTION', anchor: cfiRange, quote })
    })
    rendition.on('unselected', () => post({ type: 'SELECTION_CLEAR' }))
    replayHighlights()
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}

function applyHighlight(annotation) {
  if (!rendition || !annotation || typeof annotation.anchor !== 'string') return
  try {
    rendition.annotations.highlight(
      annotation.anchor,
      {},
      null,
      `scriptor-${annotation.id}`,
      { fill: annotation.color || '#facc15', 'fill-opacity': '.3', 'mix-blend-mode': 'multiply' },
    )
  } catch {
    // A stale CFI remains persisted but is not allowed to break the reader.
  }
}

function replayHighlights() {
  for (const annotation of annotations.values()) applyHighlight(annotation)
}

function postPosition(location) {
  const start = location?.start
  if (typeof start?.cfi !== 'string' || !start.cfi) return
  const section = Number.isSafeInteger(start.index) && start.index >= 0 && start.index < 1_000_000
    ? start.index + 1
    : undefined
  post({ type: 'POSITION', position: start.cfi, ...(section === undefined ? {} : { section }) })
}

async function goTo(position) {
  if (!rendition || typeof position !== 'string') return
  if (position === 'prev') await rendition.prev()
  else if (position === 'next') await rendition.next()
  else await rendition.display(position)
}

function zoomBy(delta) {
  if (!rendition) return
  const current = Number.parseFloat(rendition.themes.fontSize?.() || '100') || 100
  const next = Math.max(60, Math.min(200, current + (Number(delta) || 0) * 100))
  rendition.themes.fontSize(`${next}%`)
}

function handleReaderKeydown(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target
  const tagName = target?.tagName
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || target?.isContentEditable) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    void goTo('prev')
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    void goTo('next')
  } else if (event.key === '+' || event.key === '=') {
    event.preventDefault()
    zoomBy(.25)
  } else if (event.key === '-') {
    event.preventDefault()
    zoomBy(-.25)
  }
}

document.addEventListener('keydown', handleReaderKeydown)

window.addEventListener('message', async (event) => {
  if (event.source !== parent || event.origin !== parentOrigin) return
  const msg = event.data
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return
  switch (msg.type) {
    case 'READY_REQUEST':
      if (typeof window.ePub === 'function') post({ type: 'READY' })
      break
    case 'LOAD_BYTES':
      if (!(msg.bytes instanceof ArrayBuffer)) return
      await loadDocument(new Uint8Array(msg.bytes))
      break
    case 'GOTO':
      await goTo(msg.position)
      break
    case 'ZOOM':
      zoomBy(msg.delta)
      break
    case 'HIGHLIGHT':
      if (msg.annotation?.id) {
        if (!annotations.has(msg.annotation.id) && annotations.size >= MAX_ANNOTATIONS) return
        annotations.set(msg.annotation.id, msg.annotation)
        applyHighlight(msg.annotation)
      }
      break
    case 'HIGHLIGHTS':
      annotations.clear()
      if (Array.isArray(msg.annotations)) {
        for (const annotation of msg.annotations.slice(0, MAX_ANNOTATIONS)) {
          if (annotation?.id) annotations.set(annotation.id, annotation)
        }
      }
      replayHighlights()
      break
  }
})
