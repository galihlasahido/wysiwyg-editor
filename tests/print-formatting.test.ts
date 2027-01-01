import { afterEach, describe, expect, it } from 'vitest';
import { createEditor, createFonts, defaultPlugins, normalizeBorder, normalizeFontSize, Fonts, FONT_SIZES_PT, type Editor } from '../src';

let editor: Editor;
const open = (content: string, extra = {}) => {
  const element = document.createElement('div');
  document.body.append(element);
  editor = createEditor({ element, content, ...extra });
  return editor;
};
const points = { plugins: defaultPlugins.map((p) => (p === Fonts ? createFonts({ sizes: FONT_SIZES_PT }) : p)) };
/** Put the cursor in the text `t`. */
const cursorIn = (t: string) => {
  let at = -1;
  editor.view.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.includes(t)) at = pos; });
  const { state } = editor.view;
  const Sel = state.selection.constructor as unknown as { near(p: unknown): typeof state.selection };
  editor.view.dispatch(state.tr.setSelection(Sel.near(state.doc.resolve(at))));
};
const roundTrip = (html: string) => { const out = open(html).getHTML(); return open(out).getHTML() === out ? out : 'not stable'; };
afterEach(() => editor?.destroy());

describe('font size in points', () => {
  it('keeps points and pixels, also outside the list, and drops the rest', () => {
    expect(roundTrip('<p><span style="font-size: 12pt">a</span><span style="font-size: 13px">b</span></p>')).toContain('font-size: 12pt');
    expect(editor.getHTML()).toContain('font-size: 13px');
    expect(['12pt', '10.5pt', '14', '14px'].map(normalizeFontSize)).toEqual(['12pt', '10.5pt', '14', '14']);
    expect(['0pt', '999px', '2em', '12pt;color:red', 'calc(1px)'].map(normalizeFontSize)).toEqual([null, null, null, null, null]);
  });
  it('offers the sizes given and steps through them', () => {
    open('<p>teks</p>', points);
    editor.execute('selectAll');
    expect(editor.execute('fontSize', '12pt')).toBe(true);
    expect(editor.getHTML()).toContain('font-size: 12pt');
    editor.execute('fontSizeStep', 1);
    expect(editor.getHTML()).toContain('font-size: 14pt');
  });
});

describe('tables that print as they look', () => {
  it('writes the column width as CSS and reads it back without data-colwidth', () => {
    const out = roundTrip('<table><tr><td data-colwidth="120"><p>a</p></td><td><p>b</p></td></tr></table>');
    expect(out).toContain('width: 120px');
    expect(open(out.replace(/ data-colwidth="[^"]*"/g, '')).getHTML()).toBe(out);
  });
  it('splits the width of a merged cell over its columns', () => {
    expect(roundTrip('<table><tr><td colspan="2" style="width: 200px"><p>a</p></td></tr><tr><td><p>b</p></td><td><p>c</p></td></tr></table>')).toContain('data-colwidth="100,100"');
  });
  it('keeps borders and vertical alignment', () => {
    const out = roundTrip('<table><tr><td style="border: 0; vertical-align: middle"><p>a</p></td><td style="border: 2px solid rgb(255, 0, 0)"><p>b</p></td></tr></table>');
    expect(out).toContain('border: 0px');
    expect(out).toContain('vertical-align: middle');
    expect(out).toMatch(/border: 2px solid (#ff0000|rgb\(255, 0, 0\))/);
  });
  it('refuses a border that is not a plain one', () => {
    expect(['1px solid #000', 'none'].map(normalizeBorder)).toEqual(['1px solid #000', 'none']);
    expect(['1px solid red;position:fixed', 'url(x)', '1px solid url(x)'].map(normalizeBorder)).toEqual([null, null, null]);
  });
  it('sets the border of the whole table, and takes it away again', () => {
    open('<table><tr><td><p>a</p></td><td><p>b</p></td></tr></table>');
    cursorIn('a');
    expect(editor.execute('tableBorder', 'none')).toBe(true);
    expect(editor.getHTML().match(/border: 0px/g)).toHaveLength(2);
    editor.execute('tableBorder', '');
    expect(editor.getHTML()).not.toContain('border: 0px');
    expect(editor.execute('tableBorder', 'url(x)')).toBe(false);
    editor.execute('cellVerticalAlign', 'bottom');
    expect(editor.getHTML().match(/vertical-align: bottom/g)).toHaveLength(1);
  });
});

it('a page break carries its own CSS and survives without data attributes', () => {
  open('<p>a</p><div data-page-break></div><p>b</p>', { pages: true });
  const out = editor.getHTML();
  expect(out).toContain('page-break-after: always');
  const cleaned = '<p>a</p><div class="wy-manual-break"></div><p>b</p>';
  expect(open(cleaned, { pages: true }).getHTML()).toBe(out);
});

it('context menu labels follow the locale', () => {
  open('<p>a</p>', { locale: 'id' });
  expect(editor.t('menu.Insert row above', 'x')).toBe('Sisipkan baris di atas');
});

it('typing goes on after a page break or a line at the end of the document', () => {
  for (const command of ['pageBreak', 'horizontalRule']) {
    open('<p><strong>satu</strong></p>', { pages: true });
    const { state } = editor.view;
    editor.view.dispatch(state.tr.setSelection((state.selection.constructor as unknown as { atEnd(d: unknown): typeof state.selection }).atEnd(state.doc)));
    expect(editor.execute(command)).toBe(true);
    editor.view.dispatch(editor.view.state.tr.insertText('dua'));
    expect(editor.getHTML()).toMatch(/^<p><strong>satu<\/strong><\/p><(div|hr)[^>]*>(<\/div>)?<p>dua<\/p>$/);
    editor.destroy();
  }
  open('<p>a</p>');
});
