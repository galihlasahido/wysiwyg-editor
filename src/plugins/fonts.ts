import { toggleMark } from 'prosemirror-commands';
import type { MarkSpec } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import type { EditorPlugin } from '../types';
import { LINE_HEIGHTS } from './helpers';

export const FONT_FAMILIES = ['Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'];
export const FONT_SIZES = ['10', '12', '14', '16', '18', '24', '32', '48'];
/** The sizes a word processor offers, in points: pass them to `createFonts` for documents that are printed. */
export const FONT_SIZES_PT = ['8pt', '9pt', '10pt', '11pt', '12pt', '14pt', '16pt', '18pt', '20pt', '24pt', '28pt', '36pt', '48pt', '72pt'];

/** A font size is a number of pixels ('14') or of points ('12pt'), from 1 to 400. Anything else is dropped (no CSS injection). */
export function normalizeFontSize(v: string): string | null {
  const m = /^(\d{1,3}(?:\.\d{1,2})?)(px|pt)?$/.exec(v.trim());
  if (!m || +m[1] < 1 || +m[1] > 400) return null;
  return `${+m[1]}${m[2] === 'pt' ? 'pt' : ''}`;
}
const fontSizeCss = (v: string) => (v.endsWith('pt') ? v : `${v}px`);

function firstFamily(v: string): string | null {
  const first = v.split(',')[0].trim().replace(/^["']|["']$/g, '');
  return FONT_FAMILIES.find((f) => f.toLowerCase() === first.toLowerCase()) ?? null;
}

const fontFamily: MarkSpec = {
  attrs: { value: {} },
  parseDOM: [{ style: 'font-family', getAttrs: (v) => { const f = firstFamily(v as string); return f ? { value: f } : false; } }],
  toDOM: (m) => { const f = firstFamily(String(m.attrs.value)); return ['span', f ? { style: `font-family: '${f}'` } : {}, 0]; },
};

const fontSize: MarkSpec = {
  attrs: { value: {} },
  parseDOM: [{ style: 'font-size', getAttrs: (v) => { const size = /(px|pt)$/.test(v as string) ? normalizeFontSize(v as string) : null; return size ? { value: size } : false; } }],
  toDOM: (m) => { const size = normalizeFontSize(String(m.attrs.value)); return ['span', size ? { style: `font-size: ${fontSizeCss(size)}` } : {}, 0]; },
};

function markValue(state: EditorState, name: string): string {
  const type = state.schema.marks[name];
  const { $from, from, to, empty } = state.selection;
  if (empty) return (state.storedMarks || $from.marks()).find((m) => m.type === type)?.attrs.value ?? '';
  let v = '';
  state.doc.nodesBetween(from, to, (n) => void (v ||= n.marks.find((m) => m.type === type)?.attrs.value ?? ''));
  return v;
}

export interface FontOptions {
  /** Sizes in the list: '14' is pixels, '12pt' is points. Default `FONT_SIZES`. Any other size in the text is kept and shown. */
  sizes?: string[];
}

/** Font family, font size and line spacing, with your own list of sizes. Use it in place of `Fonts`. */
export const createFonts = ({ sizes = FONT_SIZES }: FontOptions = {}): EditorPlugin => ({
  name: 'fonts',
  marks: { font_family: fontFamily, font_size: fontSize },
  setup(editor) {
    editor.extensions.fontSizes = sizes;
    const setMark = (name: string) => (e: typeof editor, value: string) => {
      const type = e.schema.marks[name];
      const { state, dispatch } = e.view;
      const { from, to, empty } = state.selection;
      dispatch(empty ? state.tr.removeStoredMark(type) : state.tr.removeMark(from, to, type));
      return value ? toggleMark(type, { value })(e.view.state, e.view.dispatch) : true;
    };
    editor.registerCommand('fontFamily', setMark('font_family'));
    editor.registerCommand('fontSize', setMark('font_size'));
    editor.registerCommand('lineHeight', (e, value: string) => {
      const { state, dispatch } = e.view;
      const tr = state.tr;
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (node.isTextblock && 'lineHeight' in node.type.spec.attrs!) tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: value || null });
      });
      dispatch(tr);
      return true;
    });
  },
  toolbar: [
    { type: 'select', name: 'fontFamily', label: 'Font', command: 'fontFamily', options: [{ label: 'Font', value: '' }, ...FONT_FAMILIES.map((f) => ({ label: f, value: f }))], getValue: (s) => markValue(s, 'font_family') },
    { type: 'select', name: 'fontSize', label: 'Font size', command: 'fontSize', options: [{ label: 'Size', value: '' }, ...sizes.map((f) => ({ label: f.replace(/pt$/, ''), value: f }))], getValue: (s) => markValue(s, 'font_size') },
    { type: 'select', name: 'lineHeight', label: 'Line spacing', command: 'lineHeight', options: [{ label: 'Spacing', value: '' }, ...LINE_HEIGHTS.map((l) => ({ label: l, value: l }))], getValue: (s) => s.selection.$from.parent.attrs.lineHeight ?? '' },
  ],
});

export const Fonts: EditorPlugin = createFonts();
