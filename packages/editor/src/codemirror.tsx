import { liveSelectionField, setLiveSelections } from './live-selections.ts'
import { autocompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, isolateHistory, redo } from '@codemirror/commands'
import { syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { Compartment, EditorState, Prec, Transaction } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

import { autoPairExtension } from './auto-pair.ts'
import { scriptorMarkdownExtension } from './markdown/markdown-language.ts'
import { editorA11yExtension } from './a11y.ts'
import { distractionFreeExtension, setDistractionFreeClass } from './distraction-free.ts'
import { findReplaceExtension } from './find-replace.ts'
import { markdownLintExtension } from './markdown-lint.ts'
import { pasteHandlerExtension } from './paste-handler.ts'
import { typewriterExtension, focusDimExtension } from './typewriter.ts'
import {
  dispatchEditorAutocompleteContext,
  editorAutocompleteSource,
  type EditorAutocompleteContext,
} from './editor-autocomplete.ts'
import {
  proseAutosuggestSource,
  proseAutosuggestState,
  dispatchProseCorpus,
  type ProseCorpus,
} from './prose-autosuggest.ts'
import { frontmatterGutterExtension } from './frontmatter-gutter.ts'
import {
  dispatchSnippetCatalog,
  dispatchSnippetContext,
  snippetAutocompleteSource,
  snippetAutocompleteState,
} from './snippet-autocomplete.ts'
import type { SnippetCatalogEntry } from './snippet-catalog.ts'
import { insertExpandedSnippet, looksLikeSnippetTemplate, snippetExtension } from './snippets.ts'
import { loadHunspellDictionary, spellcheckExtension } from './spellcheck.ts'
import { configureLanguageTool, languageToolLintExtension } from './language-tool-lint.ts'
import { tableContextMenuExtension } from './table-context-menu.ts'
import { tableEditorExtension } from './table-editor.ts'
import { generateToc, tocField, type TocEntry } from './toc-field.ts'
import { applyEditorTransform, type EditorTransformAction } from './transforms'
import { applyTypographyAction, type TypographyAction } from './typography-transforms.ts'
import {
  setVimModeCallbacks,
  setVimModeEnabled,
  vimModeCompartment,
  vimModeExtension,
} from './vim-mode.ts'
import { taskToggleClickExtension } from './task-toggle.ts'
import { wysiwygDecorationExtension } from './wysiwyg-decorations.ts'
import { wikilinkHoverTooltip, type WikilinkPreviewResolver } from './wikilink-hover-tooltip.ts'
import { wikilinkDecorationExtension } from './wikilink-decorations.ts'
import { visualBlockDecorations } from './visual-block-decorations.ts'
import type { MarkdownVisualBlockRenderer } from './visual-block.ts'
import {
  editorThemeCompartment,
  editorThemeExtension,
  type EditorThemeId,
} from './editor-themes.ts'
import type { MarkdownEditorHandle } from './editor-types.ts'
import type { CollaborativeEditorBinding, CollaborativeEditorConnection } from './collaboration-port.ts'
import {
  countCharacters,
  countWords,
  type EditorAdapter,
  type EditorAdapterOptions,
  type EditorStats,
} from './adapter'
import type { SnippetVariableContext } from './snippet-parser.ts'

const collaborationReadOnlyCompartment = new Compartment()
const spellcheckCompartment = new Compartment()
const languageToolCompartment = new Compartment()
const wysiwygCompartment = new Compartment()
const typewriterCompartment = new Compartment()
const focusDimCompartment = new Compartment()
const lineNumbersCompartment = new Compartment()
const wikilinkHoverCompartment = new Compartment()
const visualBlockCompartment = new Compartment()
const themeCompartment = editorThemeCompartment()

class CodeMirrorAdapter implements EditorAdapter {
  imageHandler: EditorAdapterOptions['saveImageFromClipboard']
  private view: EditorView
  private collaborationConnection: CollaborativeEditorConnection | null = null
  private collaborationError: ((error: unknown) => void) | null = null
  private applyingRemote = false
  private destroyed = false
  private externalReadOnly = false
  private collaborationReadOnly = false
  private effectiveReadOnly = false
  private onVisibleLineChange?: (line: number) => void
  private scrollListener?: () => void
  private snippetContext: SnippetVariableContext
  private visualBlockRenderer: MarkdownVisualBlockRenderer | null

  constructor(host: HTMLElement, options: EditorAdapterOptions) {
    this.onVisibleLineChange = options.onVisibleLineChange
    this.externalReadOnly = Boolean(options.readOnly)
    this.effectiveReadOnly = this.externalReadOnly
    this.snippetContext = options.snippetContext ?? {}
    this.visualBlockRenderer = options.visualBlockRenderer ?? null
    this.imageHandler = options.saveImageFromClipboard
    const completionSources = [
      snippetAutocompleteSource,
      editorAutocompleteSource,
      proseAutosuggestSource({ minPrefix: 3, maxSuggestions: 8 }),
    ]
    const extensions = [
      lineNumbersCompartment.of(options.showLineNumbers === false ? [] : lineNumbers()),
      tocField,
      editorA11yExtension(),
      ...frontmatterGutterExtension,
      ...tableEditorExtension(!options.readOnly),
      tableContextMenuExtension(),
      ...snippetExtension(),
      ...snippetAutocompleteState(options.snippetContext),
      ...proseAutosuggestState(),
      autocompletion({
        activateOnTyping: true,
        defaultKeymap: true,
        override: completionSources,
      }),
      findReplaceExtension(),
      autoPairExtension(),
      pasteHandlerExtension(() => this.imageHandler),
      markdownLintExtension(),
      taskToggleClickExtension(),
      wikilinkDecorationExtension(),
      history(),
      scriptorMarkdownExtension(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      // Some layouts emit lowercase z even with Shift. Handle redo before Mod-z can undo again.
      Prec.highest(EditorView.domEventHandlers({
        keydown(event, view) {
          if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) ||
              !event.shiftKey || event.key.toLowerCase() !== 'z' || view.state.readOnly) return false
          redo(view)
          return true
        },
      })),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      vimModeCompartment.of(options.vimMode ? vimModeExtension() : []),
      themeCompartment.of(editorThemeExtension(options.editorTheme ?? 'light')),
      spellcheckCompartment.of(options.spellcheck ? spellcheckExtension() : []),
      wysiwygCompartment.of(options.wysiwyg ? wysiwygDecorationExtension() : []),
      typewriterCompartment.of(typewriterExtension(options.typewriter ?? false)),
      focusDimCompartment.of(focusDimExtension(options.focusDim ?? false)),
      distractionFreeExtension(options.distractionFree ?? false),
      languageToolCompartment.of(options.languageTool ? languageToolLintExtension() : []),
      wikilinkHoverCompartment.of(
        options.wikilinkPreviewResolver
          ? wikilinkHoverTooltip(options.wikilinkPreviewResolver)
          : [],
      ),
      visualBlockCompartment.of(visualBlockDecorations(this.visualBlockRenderer)),
      EditorView.lineWrapping,
      EditorView.theme({
        '&': {
          height: '100%',
          backgroundColor: 'transparent',
        },
        '.cm-scroller': {
          fontFamily: 'var(--editor-font-family, var(--mono))',
          fontSize: 'var(--editor-font-size, 14.5px)',
          lineHeight: 'var(--editor-line-height, 1.72)',
        },
        '.cm-content': {
          padding: 'var(--editor-padding, 14px 18px 64px)',
          caretColor: 'var(--primary)',
        },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          borderRight: '1px solid var(--border)',
          color: 'var(--muted)',
        },
        '.cm-lineNumbers .cm-gutterElement': {
          color: 'var(--muted)',
        },
        '.cm-lineNumbers .cm-gutterElement.cm-activeLineGutter': {
          color: 'var(--ink-strong)',
          fontWeight: '600',
        },
        '&.cm-focused .cm-cursor': {
          borderLeftColor: 'var(--primary)',
        },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
          backgroundColor: 'var(--primary-soft) !important',
        },
      }),
      liveSelectionField,
      collaborationReadOnlyCompartment.of(EditorState.readOnly.of(Boolean(options.readOnly))),
      EditorState.changeFilter.of(tr =>
        !tr.docChanged || this.applyingRemote ||
          (!this.collaborationReadOnly && (this.collaborationConnection?.acceptsDraft?.(tr.newDoc.toString()) ?? true)),
      ),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !this.applyingRemote) {
          if (this.collaborationConnection) {
            void this.collaborationConnection.localChange().catch(error => this.collaborationError?.(error))
          } else {
            options.onChange?.(update.state.doc.toString())
          }
        }
        // Cursor/selection movement is the semantic "active writing line".
        // Do not emit for a controlled-value sync alone: the sibling editor
        // receives those document transactions too and would otherwise bounce
        // its stale selection back to the editor the user is actively typing in.
        if (update.selectionSet && this.onVisibleLineChange) {
          const line = update.state.doc.lineAt(update.state.selection.main.head).number
          this.onVisibleLineChange(line)
        }
      }),
    ]

    if (!options.initialValue) {
      extensions.push(placeholder('Start writing Markdown...'))
    }

    if (options.vimMode || options.onVimSave || options.onVimQuit) {
      setVimModeCallbacks({
        onSave: options.onVimSave,
        onQuit: options.onVimQuit,
      })
    }

    this.view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: options.initialValue ?? '',
        extensions,
      }),
    })

    if (options.autocompleteContext) {
      dispatchEditorAutocompleteContext(this.view, options.autocompleteContext)
    }

    if (this.onVisibleLineChange) {
      this.scrollListener = () => {
        const block = this.view.lineBlockAtHeight(this.view.scrollDOM.scrollTop)
        const line = this.view.state.doc.lineAt(block.from).number
        this.onVisibleLineChange?.(line)
      }
      this.view.scrollDOM.addEventListener('scroll', this.scrollListener, { passive: true })
    }

    if (options.snippetCatalog?.length) {
      dispatchSnippetCatalog(this.view, options.snippetCatalog)
    }
    dispatchSnippetContext(this.view, this.snippetContext)
  }

  /** Reconfigure only the read-only facet; the CodeMirror view, selections,
   * history and other extension compartments remain mounted. */
  setReadOnly(value: boolean): void {
    this.externalReadOnly = value
    this.reconfigureReadOnly()
  }

  private reconfigureReadOnly(): void {
    if (this.destroyed) return
    const next = (this.collaborationConnection ? false : this.externalReadOnly) || this.collaborationReadOnly
    if (next === this.effectiveReadOnly) return
    this.effectiveReadOnly = next
    this.view.dispatch({
      effects: collaborationReadOnlyCompartment.reconfigure(EditorState.readOnly.of(next)),
    })
  }

  attachCollaboration(binding: CollaborativeEditorBinding): () => void {
    if (this.collaborationConnection) throw new Error('Collaboration editor already attached')
    this.collaborationError = binding.onError
    const connection = binding.connect({
      getValue: () => this.getValue(),
      selection: () => this.view.state.selection.main,
      showSelections: ranges => {
        if (!this.destroyed) this.view.dispatch({ effects: setLiveSelections.of(ranges) })
      },
      setReadOnly: (value) => {
        this.collaborationReadOnly = value
        // A CodeMirror view must not dispatch during its own update listener.
        queueMicrotask(() => {
          if (!this.destroyed && this.collaborationConnection === connection) {
            this.reconfigureReadOnly()
          }
        })
      },
      applyRemoteEdit: ({ from, to, insert }) => {
        this.applyingRemote = true
        try {
          this.view.dispatch({
            changes: { from, to, insert },
            annotations: Transaction.addToHistory.of(false),
          })
        } finally {
          this.applyingRemote = false
        }
      },
    })
    this.collaborationConnection = connection
    this.reconfigureReadOnly()
    return () => {
      if (this.collaborationConnection === connection) {
        this.collaborationConnection = null
        this.collaborationError = null
        connection.dispose()
        this.collaborationReadOnly = false
        this.reconfigureReadOnly()
      }
    }
  }

  setSnippetCatalog(entries: SnippetCatalogEntry[]): void {
    dispatchSnippetCatalog(this.view, entries)
  }

  setSnippetContext(context: SnippetVariableContext): void {
    this.snippetContext = context
    dispatchSnippetContext(this.view, context)
  }

  setAutocompleteContext(context: EditorAutocompleteContext): void {
    dispatchEditorAutocompleteContext(this.view, context)
  }

  setProseCorpus(corpus: ProseCorpus): void {
    dispatchProseCorpus(this.view, corpus)
  }

  setVimMode(enabled: boolean): void {
    setVimModeEnabled(this.view, enabled)
  }

  setSpellcheck(enabled: boolean): void {
    this.view.dispatch({
      effects: spellcheckCompartment.reconfigure(enabled ? spellcheckExtension() : []),
    })
  }

  setLanguageTool(enabled: boolean): void {
    configureLanguageTool({ enabled })
    this.view.dispatch({
      effects: languageToolCompartment.reconfigure(enabled ? languageToolLintExtension() : []),
    })
  }

  setWysiwyg(enabled: boolean): void {
    this.view.dispatch({
      effects: wysiwygCompartment.reconfigure(enabled ? wysiwygDecorationExtension() : []),
    })
  }

  setTypewriter(enabled: boolean): void {
    this.view.dispatch({
      effects: typewriterCompartment.reconfigure(typewriterExtension(enabled)),
    })
  }

  setFocusDim(enabled: boolean): void {
    this.view.dispatch({
      effects: focusDimCompartment.reconfigure(focusDimExtension(enabled)),
    })
  }

  setWikilinkPreviewResolver(resolver: WikilinkPreviewResolver | null): void {
    this.view.dispatch({
      effects: wikilinkHoverCompartment.reconfigure(
        resolver ? wikilinkHoverTooltip(resolver) : [],
      ),
    })
  }

  setVisualBlockRenderer(renderer: MarkdownVisualBlockRenderer | null): void {
    if (renderer === this.visualBlockRenderer) return
    this.visualBlockRenderer = renderer
    this.view.dispatch({
      effects: visualBlockCompartment.reconfigure(visualBlockDecorations(renderer)),
    })
  }

  setShowLineNumbers(enabled: boolean): void {
    this.view.dispatch({
      effects: lineNumbersCompartment.reconfigure(enabled ? lineNumbers() : []),
    })
  }

  setEditorTheme(theme: EditorThemeId): void {
    this.view.dispatch({
      effects: themeCompartment.reconfigure(editorThemeExtension(theme)),
    })
  }

  getValue(): string {
    return this.view.state.doc.toString()
  }

  setValue(markdown: string): void {
    const current = this.getValue()
    if (current === markdown) return

    // The split workspace keeps two editor views on one canonical Markdown
    // draft. Mirror only the changed span instead of replacing the whole
    // document on every keystroke, which preserves the sibling editor's
    // selection, viewport mapping, and useful undo granularity.
    let from = 0
    const sharedLength = Math.min(current.length, markdown.length)
    while (from < sharedLength && current.charCodeAt(from) === markdown.charCodeAt(from)) from += 1

    let currentTo = current.length
    let markdownTo = markdown.length
    while (
      currentTo > from &&
      markdownTo > from &&
      current.charCodeAt(currentTo - 1) === markdown.charCodeAt(markdownTo - 1)
    ) {
      currentTo -= 1
      markdownTo -= 1
    }

    this.view.dispatch({
      changes: { from, to: currentTo, insert: markdown.slice(from, markdownTo) },
    })
  }

  focus(): void {
    this.view.focus()
  }

  scrollToLine(lineNumber: number, focus = true): void {
    const lineIndex = Math.max(1, Math.min(lineNumber, this.view.state.doc.lines))
    const line = this.view.state.doc.line(lineIndex)
    this.view.dispatch({
      selection: focus ? { anchor: line.from } : undefined,
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    })
    if (focus) {
      this.view.focus()
    }
  }

  getTopVisibleLine(): number {
    const block = this.view.lineBlockAtHeight(this.view.scrollDOM.scrollTop)
    return this.view.state.doc.lineAt(block.from).number
  }

  getScrollElement(): HTMLElement {
    return this.view.scrollDOM
  }

  getToc(): TocEntry[] {
    return generateToc(this.view.state)
  }

  insertSnippet(text: string): void {
    if (this.effectiveReadOnly || this.collaborationReadOnly) return
    const range = this.view.state.selection.main
    if (looksLikeSnippetTemplate(text)) {
      insertExpandedSnippet(this.view, text, range.from, range.to, this.snippetContext)
      this.view.focus()
      return
    }

    this.view.dispatch({
      annotations: isolateHistory.of('full'),
      changes: { from: range.from, to: range.to, insert: text },
      selection: { anchor: range.from + text.length },
    })
    this.view.focus()
  }

  applyTransform(action: EditorTransformAction): void {
    if (this.effectiveReadOnly || this.collaborationReadOnly) return
    applyEditorTransform(this.view, action)
  }

  applyTypography(action: TypographyAction): void {
    if (this.effectiveReadOnly || this.collaborationReadOnly) return
    applyTypographyAction(this.view, action)
  }

  getStats(): EditorStats {
    const value = this.getValue()
    return {
      words: countWords(value),
      characters: countCharacters(value),
    }
  }

  destroy(): void {
    this.destroyed = true
    this.imageHandler = undefined
    this.collaborationConnection?.dispose()
    this.collaborationConnection = null
    if (this.scrollListener) {
      this.view.scrollDOM.removeEventListener('scroll', this.scrollListener)
    }
    this.view.destroy()
  }
}

export type { MarkdownEditorHandle } from './editor-types.ts'

export interface MarkdownEditorProps {
  value: string
  onChange: (markdown: string) => void
  className?: string
  readOnly?: boolean
  scrollToLine?: number | null
  insertRequest?: { seq: number; text: string } | null
  transformRequest?: { seq: number; action: EditorTransformAction } | null
  typographyRequest?: { seq: number; action: TypographyAction } | null
  onVisibleLineChange?: (line: number) => void
  scrollSyncEnabled?: boolean
  snippetContext?: SnippetVariableContext
  snippetCatalog?: SnippetCatalogEntry[]
  autocompleteContext?: EditorAutocompleteContext
  saveImageFromClipboard?: (file: File) => Promise<string | null>
  visualBlockRenderer?: MarkdownVisualBlockRenderer | null
  vimMode?: boolean
  spellcheck?: boolean
  languageTool?: boolean
  wysiwyg?: boolean
  typewriter?: boolean
  focusDim?: boolean
  distractionFree?: boolean
  /** Secondary synchronized editors must not own the document-wide focus class. */
  manageDistractionFreeClass?: boolean
  showLineNumbers?: boolean
  editorTheme?: EditorThemeId
  onVimSave?: () => void | Promise<void>
  onVimQuit?: () => void | Promise<void>
  collaboration?: CollaborativeEditorBinding
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(function MarkdownEditor(
  {
    value,
    onChange,
    className,
    readOnly,
    scrollToLine,
    insertRequest,
    transformRequest,
    typographyRequest,
    onVisibleLineChange,
    scrollSyncEnabled = false,
    snippetContext,
    snippetCatalog,
    autocompleteContext,
    vimMode = false,
    spellcheck = false,
    languageTool = false,
    wysiwyg = false,
    typewriter = false,
    focusDim = false,
    distractionFree = false,
    manageDistractionFreeClass = true,
    showLineNumbers = true,
    editorTheme = 'light',
    onVimSave,
    onVimQuit,
    saveImageFromClipboard,
    visualBlockRenderer,
    collaboration,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null)
  const adapterRef = useRef<CodeMirrorAdapter | null>(null)

  const onChangeRef = useRef(onChange)
  const onVisibleLineChangeRef = useRef(onVisibleLineChange)
  const onVimSaveRef = useRef(onVimSave)
  const onVimQuitRef = useRef(onVimQuit)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    onVisibleLineChangeRef.current = scrollSyncEnabled ? onVisibleLineChange : undefined
  }, [onVisibleLineChange, scrollSyncEnabled])

  useEffect(() => {
    onVimSaveRef.current = onVimSave
    onVimQuitRef.current = onVimQuit
    if (!vimMode && !onVimSave && !onVimQuit) return
    setVimModeCallbacks({
      onSave: () => onVimSaveRef.current?.(),
      onQuit: () => onVimQuitRef.current?.(),
    })
  }, [onVimSave, onVimQuit, vimMode])

  const lastEmittedValueRef = useRef<string | null>(null)

  useImperativeHandle(ref, () => ({
    scrollToLine: (line, focus) => adapterRef.current?.scrollToLine(line, focus),
    getTopVisibleLine: () => adapterRef.current?.getTopVisibleLine() ?? 1,
    getScrollElement: () => adapterRef.current?.getScrollElement() ?? null,
    getToc: () => adapterRef.current?.getToc() ?? [],
    setVimMode: (enabled) => adapterRef.current?.setVimMode(enabled),
    setSpellcheck: (enabled) => adapterRef.current?.setSpellcheck(enabled),
    setLanguageTool: (enabled) => adapterRef.current?.setLanguageTool(enabled),
    setWysiwyg: (enabled) => adapterRef.current?.setWysiwyg(enabled),
    setTypewriter: (enabled) => adapterRef.current?.setTypewriter(enabled),
    setFocusDim: (enabled) => adapterRef.current?.setFocusDim(enabled),
    setEditorTheme: (theme) => adapterRef.current?.setEditorTheme(theme),
    applyTransform: (action) => adapterRef.current?.applyTransform(action),
    applyTypography: (action) => adapterRef.current?.applyTypography(action),
    insertSnippet: (text) => adapterRef.current?.insertSnippet(text),
  }))

  useEffect(() => {
    if (!hostRef.current) return

    const adapter = new CodeMirrorAdapter(hostRef.current, {
      initialValue: value,
      onChange: (markdown) => {
        lastEmittedValueRef.current = markdown
        onChangeRef.current(markdown)
      },
      readOnly,
      // Install the lightweight listener once. Whether synchronization is
      // active is owned by the mutable callback ref above, so entering/leaving
      // Split never destroys the editor (and therefore never drops caret/undo).
      onVisibleLineChange: (line) => onVisibleLineChangeRef.current?.(line),
      snippetContext,
      snippetCatalog,
      autocompleteContext,
      vimMode,
      spellcheck,
      languageTool,
      wysiwyg,
      typewriter,
      focusDim,
      distractionFree,
      showLineNumbers,
      editorTheme,
      onVimSave: () => onVimSaveRef.current?.(),
      onVimQuit: () => onVimQuitRef.current?.(),
      saveImageFromClipboard,
      visualBlockRenderer,
    })
    adapterRef.current = adapter

    return () => {
      adapter.destroy()
      adapterRef.current = null
    }
    // Keyed note changes remount this view. Changing readOnly must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    adapterRef.current?.setReadOnly(Boolean(readOnly))
  }, [readOnly])

  useEffect(() => {
    if (!collaboration || !adapterRef.current) return
    return adapterRef.current.attachCollaboration(collaboration)
  }, [collaboration])

  useEffect(() => {
    if (adapterRef.current) adapterRef.current.imageHandler = saveImageFromClipboard
  }, [saveImageFromClipboard])

  useEffect(() => {
    adapterRef.current?.setVisualBlockRenderer(visualBlockRenderer ?? null)
  }, [visualBlockRenderer])

  useEffect(() => {
    if (collaboration || value === lastEmittedValueRef.current) return
    adapterRef.current?.setValue(value)
  }, [value, collaboration])

  useEffect(() => {
    if (scrollToLine && scrollToLine > 0) {
      adapterRef.current?.scrollToLine(scrollToLine)
    }
  }, [scrollToLine])

  useEffect(() => {
    if (insertRequest?.text) {
      adapterRef.current?.insertSnippet(insertRequest.text)
    }
  }, [insertRequest])

  useEffect(() => {
    adapterRef.current?.setSnippetCatalog(snippetCatalog ?? [])
  }, [snippetCatalog])

  useEffect(() => {
    if (snippetContext) {
      adapterRef.current?.setSnippetContext(snippetContext)
    }
  }, [snippetContext])

  useEffect(() => {
    if (autocompleteContext) {
      adapterRef.current?.setAutocompleteContext(autocompleteContext)
    }
  }, [autocompleteContext])

  useEffect(() => {
    adapterRef.current?.setVimMode(vimMode)
  }, [vimMode])

  useEffect(() => {
    adapterRef.current?.setSpellcheck(spellcheck)
  }, [spellcheck])

  useEffect(() => {
    adapterRef.current?.setLanguageTool(languageTool)
  }, [languageTool])

  useEffect(() => {
    adapterRef.current?.setWysiwyg(wysiwyg)
  }, [wysiwyg])

  useEffect(() => {
    adapterRef.current?.setTypewriter(typewriter)
  }, [typewriter])

  useEffect(() => {
    adapterRef.current?.setFocusDim(focusDim)
  }, [focusDim])

  useEffect(() => {
    adapterRef.current?.setShowLineNumbers(showLineNumbers)
  }, [showLineNumbers])

  useEffect(() => {
    if (!manageDistractionFreeClass) return
    setDistractionFreeClass(distractionFree)
    return () => setDistractionFreeClass(false)
  }, [distractionFree, manageDistractionFreeClass])

  useEffect(() => {
    adapterRef.current?.setEditorTheme(editorTheme)
  }, [editorTheme])

  useEffect(() => {
    if (spellcheck) {
      void loadHunspellDictionary()
    }
  }, [spellcheck])

  useEffect(() => {
    if (transformRequest?.action) {
      adapterRef.current?.applyTransform(transformRequest.action)
    }
  }, [transformRequest])

  useEffect(() => {
    if (typographyRequest?.action) {
      adapterRef.current?.applyTypography(typographyRequest.action)
    }
  }, [typographyRequest])

  return <div className={className} ref={hostRef} />
})

export type { TocEntry } from './toc-field.ts'
