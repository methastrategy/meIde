import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { oneDark } from '@codemirror/theme-one-dark';

export { EditorView };
export const editAccess = new Compartment();

export function editorAccess(readOnly: boolean) {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
}

const editorTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--ide-bg)', color: 'var(--ide-text-main)' },
  '.cm-scroller': { fontFamily: 'var(--ide-mono)', fontSize: '13px', lineHeight: '1.7' },
  '.cm-content': { padding: '15px 0 15px 8px' },
  '.cm-gutters': { backgroundColor: 'var(--ide-bg)', color: 'var(--ide-text-sub)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 9px 0 14px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#19353c' },
  '&.cm-focused': { outline: 'none' },
}, { dark: true });

function languageSupport(name: string, language: string) {
  switch (language) {
    case 'javascript':
    case 'typescript':
      return javascript({ typescript: language === 'typescript', jsx: /\.[jt]sx$/i.test(name) });
    case 'json': return json();
    case 'markdown': return markdown();
    case 'css': return css();
    case 'html': return html();
    case 'python': return python();
    case 'rust': return rust();
    default: return [];
  }
}

export function createEditorState(
  name: string, language: string, content: string,
  readOnly: boolean,
  onUpdate: (content: string | null, line: number, column: number) => void,
  extensions: Extension = [],
): EditorState {
  return EditorState.create({
    doc: content,
    extensions: [
      basicSetup, editorTheme, oneDark, keymap.of([indentWithTab]), EditorState.tabSize.of(2), editAccess.of(editorAccess(readOnly)),
      EditorState.lineSeparator.of(content.includes('\r\n') && !/(?<!\r)\n/.test(content) ? '\r\n' : '\n'),
      languageSupport(name, language), extensions,
      EditorView.contentAttributes.of({ 'aria-label': 'Code editor', spellcheck: 'false' }),
      EditorView.updateListener.of(update => {
        if (!update.docChanged && !update.selectionSet) return;
        const cursor = update.state.selection.main.head;
        const line = update.state.doc.lineAt(cursor);
        onUpdate(update.docChanged ? update.state.sliceDoc() : null, line.number, cursor - line.from + 1);
      }),
    ],
  });
}
