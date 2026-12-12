import { syntaxTree } from '@codemirror/language';
import { EditorView } from './code-editor';

export function drawMinimap(canvas: HTMLCanvasElement, editor: EditorView): void {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  const { doc } = editor.state;
  const rowHeight = Math.min(3, height / doc.lines);
  const stride = Math.max(1, Math.ceil(2 / rowHeight));
  context.fillStyle = '#6fa1ab';
  for (let row = 0; row < doc.lines; row += stride) {
    const text = doc.line(row + 1).text.slice(0, 100);
    const indent = text.length - text.trimStart().length;
    if (text.length === indent) continue;
    context.fillRect(6 + indent, row * rowHeight, Math.min(width - 12, text.length - indent), 1);
  }
  const start = doc.lineAt(editor.viewport.from).number - 1;
  const end = doc.lineAt(editor.viewport.to).number;
  const viewport = editor.scrollDOM;
  const actualStart = editor.lineBlockAtHeight(viewport.scrollTop).from;
  const actualEnd = editor.lineBlockAtHeight(viewport.scrollTop + viewport.clientHeight).to;
  const first = Math.max(start, doc.lineAt(actualStart).number - 1);
  const last = Math.min(end, doc.lineAt(actualEnd).number);
  context.fillStyle = '#85ccd225';
  context.fillRect(0, first * rowHeight, width, Math.max(3, (last - first) * rowHeight));
}

export function goToMinimapPosition(editor: EditorView, height: number, position: number): void {
  const { doc } = editor.state;
  const rowHeight = Math.min(3, height / doc.lines);
  const row = Math.max(1, Math.min(doc.lines, Math.floor(position / rowHeight) + 1));
  editor.dispatch({ effects: EditorView.scrollIntoView(doc.line(row).from, { y: 'center' }) });
}

export function updateMarkdownHeading(element: HTMLElement, editor: EditorView): void {
  const first = editor.lineBlockAtHeight(editor.scrollDOM.scrollTop).from;
  let position: number | undefined;
  syntaxTree(editor.state).iterate({
    to: first,
    enter(node) {
      if (node.from < first && /^ATXHeading[1-6]$/.test(node.name)) position = node.from;
    },
  });
  element.hidden = position === undefined;
  if (position === undefined) return;
  element.textContent = editor.state.doc.lineAt(position).text.replace(/^\s*#+\s*/, '');
  element.dataset.headingOffset = String(position);
}
