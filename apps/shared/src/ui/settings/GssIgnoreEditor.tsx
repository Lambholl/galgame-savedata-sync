import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExtension,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import './gss-ignore-editor.css'

/** {@link GssIgnoreEditor} 的属性。 */
export interface GssIgnoreEditorProps {
  /** 当前规则文本。 */
  readonly value: string
  /** 文本变化时触发；传入最新完整文本。 */
  readonly onChange: (nextValue: string) => void
  /** 是否使用深色编辑主题。 */
  readonly isDark: boolean
  /** 编辑区高度档位：compact 为紧凑高度，expanded 为展开高度；默认 compact。 */
  readonly size?: 'compact' | 'expanded'
  /** 内容为空时的占位提示。 */
  readonly placeholder?: string
  /** 是否禁用编辑。 */
  disabled?: boolean
}

const gssIgnoreLanguage = StreamLanguage.define<{ isAtLineStart: boolean }>({
  startState: () => ({ isAtLineStart: true }),
  token(stream, state) {
    if (stream.sol()) {
      state.isAtLineStart = true
    }
    if (state.isAtLineStart) {
      state.isAtLineStart = false
      if (stream.peek() === '#') {
        stream.skipToEnd()
        return 'comment'
      }
      if (stream.peek() === '!') {
        stream.next()
        return 'operatorKeyword'
      }
    }
    const ch = stream.peek()
    if (ch === '\\') {
      stream.next()
      if (!stream.eol()) {
        stream.next()
      }
      return 'escape'
    }
    if (ch === '*' || ch === '?') {
      stream.next()
      if (ch === '*' && stream.peek() === '*') {
        stream.next()
      }
      return 'keyword'
    }
    if (ch === '[') {
      stream.next()
      while (!stream.eol()) {
        const inner = stream.next()
        if (inner === '\\' && !stream.eol()) {
          stream.next()
        } else if (inner === ']') {
          break
        }
      }
      return 'keyword'
    }
    if (ch === '/') {
      stream.next()
      return 'punctuation'
    }
    stream.next()
    while (!stream.eol()) {
      const next = stream.peek()
      if (next === '\\' || next === '*' || next === '?' || next === '[' || next === '/') {
        break
      }
      stream.next()
    }
    return 'string'
  },
})

const gssIgnoreHighlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--ss-faint)', fontStyle: 'italic' },
  { tag: tags.operatorKeyword, color: 'var(--ss-ok)', fontWeight: '600' },
  { tag: tags.escape, color: 'var(--ss-only)' },
  { tag: tags.keyword, color: 'var(--ss-accent)', fontWeight: '600' },
  { tag: tags.punctuation, color: 'var(--ss-muted)' },
  { tag: tags.string, color: 'var(--ss-fg)' },
])

const baseTheme = EditorView.theme({
  '&': { outline: 'none' },
  '&.cm-focused': { outline: 'none' },
})

/** 基于 CodeMirror 6 的 `.gssignore` 规则编辑器，支持 `.gitignore` 语法高亮与明暗主题联动。 */
export function GssIgnoreEditor({
  value,
  onChange,
  isDark,
  size = 'compact',
  placeholder = '',
  disabled = false,
}: GssIgnoreEditorProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const isSyncingRef = useRef(false)
  const themeCompartmentRef = useRef(new Compartment())
  const editableCompartmentRef = useRef(new Compartment())
  const placeholderCompartmentRef = useRef(new Compartment())

  useLayoutEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }
    const themeCompartment = themeCompartmentRef.current
    const editableCompartment = editableCompartmentRef.current
    const placeholderCompartment = placeholderCompartmentRef.current
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          gssIgnoreLanguage,
          syntaxHighlighting(gssIgnoreHighlight),
          baseTheme,
          themeCompartment.of(EditorView.theme({}, { dark: isDark })),
          editableCompartment.of([
            EditorState.readOnly.of(disabled),
            EditorView.editable.of(!disabled),
          ]),
          placeholderCompartment.of(placeholder ? placeholderExtension(placeholder) : []),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !isSyncingRef.current) {
              onChangeRef.current(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // 仅在挂载时初始化 EditorView；后续 value/isDark/disabled/placeholder 变更由下方 effect 增量更新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    const current = view.state.doc.toString()
    if (value !== current) {
      isSyncingRef.current = true
      try {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
        })
      } finally {
        isSyncingRef.current = false
      }
    }
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(EditorView.theme({}, { dark: isDark })),
    })
  }, [isDark])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    view.dispatch({
      effects: editableCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    })
  }, [disabled])

  useEffect(() => {
    const view = viewRef.current
    if (!view) {
      return
    }
    view.dispatch({
      effects: placeholderCompartmentRef.current.reconfigure(
        placeholder ? placeholderExtension(placeholder) : [],
      ),
    })
  }, [placeholder])

  return (
    <div
      ref={hostRef}
      className={`ss-gssignore-editor is-${size}${disabled ? ' is-disabled' : ''}`}
    />
  )
}
