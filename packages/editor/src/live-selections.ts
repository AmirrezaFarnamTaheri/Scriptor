import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import type { LiveSelection } from './collaboration-port.ts'

class PeerCaret extends WidgetType {
  readonly peer: string
  readonly color: string
  constructor(peer: string, color: string) { super(); this.peer = peer; this.color = color }
  eq(other: PeerCaret) { return this.peer === other.peer && this.color === other.color }
  toDOM() {
    const node = document.createElement('span')
    node.className = 'live-peer-caret'
    node.style.color = this.color
    node.setAttribute('aria-hidden', 'true')
    const label = node.appendChild(document.createElement('bdi'))
    label.textContent = this.peer
    label.style.backgroundColor = this.color
    return node
  }
}

export const setLiveSelections = StateEffect.define<LiveSelection[]>()
export const liveSelectionField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(previous, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setLiveSelections)) continue
      return Decoration.set(effect.value.flatMap(({ peer, anchor, head, color }) => {
        if (Math.min(anchor, head) < 0 || Math.max(anchor, head) > tr.newDoc.length) return []
        const caret = Decoration.widget({ widget: new PeerCaret(peer, color), side: 1 }).range(head)
        if (anchor === head) return [caret]
        const mark = Decoration.mark({ class: 'live-peer-range', attributes: { style: 'background-color:' + color + '30' } })
        return [mark.range(Math.min(anchor, head), Math.max(anchor, head)), caret]
      }), true)
    }
    return previous.map(tr.changes)
  },
  provide: field => EditorView.decorations.from(field),
})
