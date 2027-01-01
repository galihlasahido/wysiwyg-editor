import { describe, expect, it, vi } from 'vitest';
import { Editor, defaultPlugins } from '../src';
import { docxToHtml, type DocxTarget } from '../src/docx-import';
import { zipDeflate, zipStore } from '../src/zip';

const enc = new TextEncoder();
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="w" xmlns:a="a" xmlns:pic="p" xmlns:v="v" xmlns:mc="mc" xmlns:wps="wps" xmlns:m="m"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

interface Parts { styles?: string; numbering?: string; footnotes?: string; rels?: string; media?: Record<string, Uint8Array>; raw?: string }
function files(body: string, p: Parts = {}) {
  const part = (root: string, inner: string) => enc.encode(`<?xml version="1.0"?><w:${root} ${W}>${inner}</w:${root}>`);
  const rel = (id: string, type: string, target: string, mode = '') => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${mode}/>`;
  const rels = (inner: string) => enc.encode(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`);
  return [
    { name: '_rels/.rels', data: rels(rel('rId1', 'officeDocument', 'word/document.xml')) },
    { name: 'word/_rels/document.xml.rels', data: rels(`${rel('s', 'styles', 'styles.xml')}${rel('n', 'numbering', 'numbering.xml')}${rel('f', 'footnotes', 'footnotes.xml')}${p.rels ?? ''}`) },
    { name: 'word/document.xml', data: p.raw ? enc.encode(p.raw) : part('document', `<w:body>${body}</w:body>`) },
    { name: 'word/styles.xml', data: part('styles', p.styles ?? '') },
    { name: 'word/numbering.xml', data: part('numbering', p.numbering ?? '') },
    { name: 'word/footnotes.xml', data: part('footnotes', p.footnotes ?? '') },
    ...Object.entries(p.media ?? {}).map(([name, data]) => ({ name: `word/media/${name}`, data })),
  ];
}
const read = async (body: string, p?: Parts, target?: DocxTarget) => docxToHtml(zipStore(files(body, p)), target);
const html = async (body: string, p?: Parts, target?: DocxTarget) => (await read(body, p, target)).html;
const r = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const P = (inner: string, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const li = (text: string, num: number, level = 0) => P(r(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`);
const lvl = (i: number, format: string, text = '', extra = '') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${extra}<w:lvlText w:val="${text}"/></w:lvl>`;
const abs = (id: number, inner: string) => `<w:abstractNum w:abstractNumId="${id}">${inner}</w:abstractNum>`;
const num = (id: number, a: number, extra = '') => `<w:num w:numId="${id}"><w:abstractNumId w:val="${a}"/>${extra}</w:num>`;
const style = (id: string, name: string, inner = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${inner}</w:style>`;

describe('docx import: text', () => {
  it('reads formatting, and a property that is switched off counts as off', async () => {
    expect(await html(P(r('a', '<w:b/>') + r('b', '<w:b w:val="0"/><w:i/>') + r('c', '<w:u w:val="single"/>') + r('d', '<w:u w:val="none"/>') + r('e', '<w:strike/>') + r('2', '<w:vertAlign w:val="superscript"/>')))).toBe('<p><strong>a</strong><em>b</em><u>c</u>d<s>e</s><sup>2</sup></p>');
  });
  it('takes bold from a character style unless the text says otherwise', async () => {
    const styles = '<w:style w:type="character" w:styleId="Kuat"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>';
    expect(await html(P(r('a', '<w:rStyle w:val="Kuat"/>') + r('b', '<w:rStyle w:val="Kuat"/><w:b w:val="false"/>')), { styles })).toBe('<p><strong>a</strong>b</p>');
  });
  it('knows a heading by the name of its style, in any language and through the styles it is based on', async () => {
    const styles = style('Judul1', 'heading 1') + style('Bab', 'Bab Kontrak', '<w:basedOn w:val="Judul1"/>') + style('TOCHeading', 'TOC Heading', '<w:basedOn w:val="Judul1"/>');
    expect(await html(P(r('A'), '<w:pStyle w:val="Judul1"/>') + P(r('B'), '<w:pStyle w:val="Bab"/>') + P(r('Isi'), '<w:pStyle w:val="TOCHeading"/>') + P(r('C'), '<w:pStyle w:val="Heading2"/>'), { styles })).toBe('<h1>A</h1><h1>B</h1><p>Isi</p><h2>C</h2>');
  });
  it('survives styles that are based on each other', async () => {
    expect(await html(P(r('x'), '<w:pStyle w:val="A"/>'), { styles: style('A', 'a', '<w:basedOn w:val="B"/>') + style('B', 'b', '<w:basedOn w:val="A"/>') })).toBe('<p>x</p>');
  });
  it('keeps alignment, quotes and rules, and drops empty paragraphs', async () => {
    const styles = style('Q', 'Quote');
    expect(await html(P(r('a'), '<w:jc w:val="both"/>') + P('') + P(r('b'), '<w:pStyle w:val="Q"/>') + P(r('c'), '<w:pStyle w:val="Q"/>') + P('', '<w:pBdr><w:bottom w:val="single"/></w:pBdr>'), { styles })).toBe('<p style="text-align: justify;">a</p><blockquote><p>b</p><p>c</p></blockquote><hr>');
  });
  it('shows inserted text, not deleted text, and joins a paragraph whose end mark was deleted', async () => {
    expect(await html(P(r('a', '') + `<w:ins>${r('b')}</w:ins><w:del><w:r><w:delText>c</w:delText></w:r></w:del>`) + P(r('one '), '<w:rPr><w:del/></w:rPr>') + P(r('two')))).toBe('<p>ab</p><p>one two</p>');
    expect(await html(P(r('last'), '<w:rPr><w:del/></w:rPr>'))).toBe('<p>last</p>');
  });
  it('reads tabs, breaks, special hyphens and the signs of symbol fonts', async () => {
    const { html: out, warnings } = await read(P('<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:noBreakHyphen/><w:sym w:font="Symbol" w:char="F06D"/><w:sym w:font="Wingdings" w:char="F0FC"/><w:sym w:font="Webdings" w:char="F061"/></w:r>'));
    expect(out).toBe('<p>a\tb<br>\u2011μ✓</p>');
    expect(warnings).toEqual(['Some signs of the font Webdings were left out.']);
  });
  it('goes into content controls and merge fields', async () => {
    expect(await html(`<w:sdt><w:sdtContent>${P(`<w:sdt><w:sdtContent>${r('a')}</w:sdtContent></w:sdt><w:fldSimple w:instr=" MERGEFIELD nama ">${r('«nama»')}</w:fldSimple><w:smartTag>${r('b')}</w:smartTag>`)}</w:sdtContent></w:sdt>`)).toBe('<p>a«nama»b</p>');
  });
});

describe('docx import: links', () => {
  const rels = `<Relationship Id="ok" Type="${REL}/hyperlink" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"/><Relationship Id="bad" Type="${REL}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>`;
  it('reads links and link fields without the line Word draws under them', async () => {
    const field = (code: string, text: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(text, '<w:u w:val="single"/>')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    expect(await html(P(`<w:hyperlink r:id="ok">${r('x', '<w:u w:val="single"/>')}</w:hyperlink>${field(' HYPERLINK "https://example.com/f" ', 'y')}${field(' PAGE ', '7')}`), { rels })).toBe('<p><a href="https://example.com/?a=1&amp;b=2">x</a><a href="https://example.com/f">y</a><u>7</u></p>');
  });
  it('keeps the words of an unsafe link but not the link', async () => {
    expect(await html(P(`<w:hyperlink r:id="bad">${r('x')}</w:hyperlink><w:fldSimple w:instr='HYPERLINK "javascript:alert(1)"'>${r('y')}</w:fldSimple>`), { rels })).toBe('<p>xy</p>');
  });
  it('cannot turn words into markup', async () => {
    const out = await html(P(r('&lt;img src=x onerror=alert(1)&gt;')));
    expect(out).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });
});

describe('docx import: lists', () => {
  const numbering = abs(0, lvl(0, 'decimal', '%1.') + lvl(1, 'bullet', '•') + lvl(2, 'lowerRoman', '%3.')) + abs(1, lvl(0, 'bullet', '•')) + abs(2, lvl(0, 'bullet', '☐')) + abs(3, lvl(0, 'bullet', '☑')) + abs(4, lvl(0, 'upperLetter', '%1.', '<w:pStyle w:val="LN"/>')) + abs(5, lvl(0, 'none')) + num(1, 0) + num(2, 1) + num(3, 2) + num(4, 3) + num(5, 4) + num(6, 5) + num(7, 0, '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>');
  it('nests flat paragraphs by level', async () => {
    expect(await html(li('a', 1) + li('b', 1, 1) + li('c', 1, 2) + li('d', 1), { numbering })).toBe('<ol><li><p>a</p><ul><li><p>b</p><ol type="i"><li><p>c</p></li></ol></li></ul></li><li><p>d</p></li></ol>');
  });
  it('goes on counting after other text, and starts again where Word does', async () => {
    expect(await html(li('a', 1) + li('b', 1) + P(r('between')) + li('c', 1) + li('d', 7), { numbering })).toBe('<ol><li><p>a</p></li><li><p>b</p></li></ol><p>between</p><ol start="3"><li><p>c</p></li></ol><ol><li><p>d</p></li></ol>');
  });
  it('takes the list from the paragraph style, leaves out lists without a marker, and ends a list with numId 0', async () => {
    const styles = style('LN', 'List Number', '<w:pPr><w:numPr><w:numId w:val="5"/></w:numPr></w:pPr>');
    expect(await html(P(r('a'), '<w:pStyle w:val="LN"/>') + P(r('b'), '<w:pStyle w:val="LN"/><w:numPr><w:numId w:val="0"/></w:numPr>') + li('c', 6), { numbering, styles })).toBe('<ol type="A"><li><p>a</p></li></ol><p>b</p><p>c</p>');
  });
  it('makes a task list of ballot boxes where the editor has one', async () => {
    expect(await html(li('a', 3) + li('b', 4), { numbering }, { tasks: true })).toBe('<ul data-task-list=""><li data-task="" data-checked="false"><p>a</p></li><li data-task="" data-checked="true"><p>b</p></li></ul>');
    expect(await html(li('a', 3), { numbering })).toBe('<ul><li><p>a</p></li></ul>');
  });
});

describe('docx import: tables, notes, pages', () => {
  const tc = (text: string, props = '') => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}${P(text ? r(text) : '')}</w:tc>`;
  it('reads heading rows and cells merged across and down', async () => {
    const t = `<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${tc('H', '<w:gridSpan w:val="2"/>')}${tc('I')}</w:tr><w:tr>${tc('a', '<w:vMerge w:val="restart"/>')}${tc('b')}${tc('')}</w:tr><w:tr>${tc('', '<w:vMerge/>')}${tc('c')}${tc('d')}</w:tr></w:tbl>`;
    expect(await html(t)).toBe('<table><tbody><tr><th colspan="2"><p>H</p></th><th><p>I</p></th></tr><tr><td rowspan="2"><p>a</p></td><td><p>b</p></td><td><p></p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table>');
  });
  it('puts a table in a cell of another', async () => {
    expect(await html(`<w:tbl><w:tr><w:tc><w:tbl><w:tr>${tc('in')}</w:tr></w:tbl>${P('')}</w:tc></w:tr></w:tbl>`)).toBe('<table><tbody><tr><td><table><tbody><tr><td><p>in</p></td></tr></tbody></table></td></tr></tbody></table>');
  });
  it('reads footnotes as footnotes, or as a list at the end when the editor has none', async () => {
    const footnotes = `<w:footnote w:type="separator" w:id="0">${P(r('---'))}</w:footnote><w:footnote w:id="1">${P('<w:r><w:footnoteRef/></w:r>' + r(' A note.'))}</w:footnote>`;
    const body = P(`${r('x')}<w:r><w:footnoteReference w:id="1"/></w:r>`);
    expect(await html(body, { footnotes }, { footnotes: true })).toBe('<p>x<sup data-footnote="A note."></sup></p>');
    expect(await html(body, { footnotes })).toBe('<p>x<sup>[1]</sup></p><ol><li><p>A note.</p></li></ol>');
  });
  it('divides a paragraph at a page break, inside formatting too', async () => {
    const body = P('<w:r><w:rPr><w:b/></w:rPr><w:t>a</w:t><w:br w:type="page"/><w:t>b</w:t></w:r>') + P('<w:r><w:br w:type="page"/></w:r>');
    expect(await html(body, {}, { pageBreaks: true })).toBe('<p><strong>a</strong></p><div data-page-break=""></div><p><strong>b</strong></p><div data-page-break=""></div>');
    expect(await html(body)).toBe('<p><strong>ab</strong></p>');
  });
});

describe('docx import: pictures and drawings', () => {
  const pic = (id: string, attrs = 'r:embed') => `<w:drawing><wp:inline><wp:extent cx="952500" cy="1"/><wp:docPr id="1" descr="Logo &quot;A&quot;"/><a:graphic><pic:pic><a:blip ${attrs}="${id}"/></pic:pic></a:graphic></wp:inline></w:drawing>`;
  const rels = `<Relationship Id="p" Type="${REL}/image" Target="media/a.png"/><Relationship Id="e" Type="${REL}/image" Target="media/a.emf"/><Relationship Id="x" Type="${REL}/image" Target="https://example.com/t.png" TargetMode="External"/>`;
  const media = { 'a.png': PNG, 'a.emf': Uint8Array.from([1, 0, 0, 0, 9]) };
  it('embeds a picture with its description and width', async () => {
    expect(await html(P(`<w:r>${pic('p')}</w:r>`), { rels, media })).toMatch(/^<p><img src="data:image\/png;base64,iVBOR[^"]+" alt="Logo &quot;A&quot;" width="100"><\/p>$/);
  });
  it('never fetches a linked picture, and says what was left out', async () => {
    const out = await read(P(`<w:r>${pic('x', 'r:link')}${pic('x')}${pic('e')}</w:r>${r('t')}`) + P('<w:r><w:drawing><wp:inline/></w:drawing></w:r><m:oMath/>'), { rels, media });
    expect(out.html).toBe('<p>t</p>');
    expect(out.warnings).toEqual(['A picture was left out: it is linked instead of embedded, too large, or of a type browsers do not show.', 'A chart or drawing was left out.', 'Equations were left out.']);
  });
  it('reads a text box once, though the file holds it twice', async () => {
    const box = `<w:txbxContent>${P(r('box'))}</w:txbxContent>`;
    expect(await html(P(`${r('a')}<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape>${box}</v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`))).toBe('<p>a</p><p>box</p>');
  });
});

describe('docx import: files', () => {
  it('reads a compressed file, and the strict form of the format with its other namespace', async () => {
    const raw = '<d:document xmlns:d="http://purl.oclc.org/ooxml/wordprocessingml/main"><d:body><d:p><d:pPr><d:jc d:val="center"/></d:pPr><d:r><d:t>strict</d:t></d:r></d:p></d:body></d:document>';
    const zip = await zipDeflate(files('', { raw }));
    expect(zip.length).toBeLessThan(zipStore(files('', { raw })).length);
    expect((await docxToHtml(zip)).html).toBe('<p style="text-align: center;">strict</p>');
  });
  it('refuses what is not a Word file, broken XML, and XML with a document type', async () => {
    const no = /not a \.docx/;
    await expect(docxToHtml(enc.encode('x'.repeat(50)))).rejects.toThrow(no);
    await expect(docxToHtml(zipStore([{ name: 'a.txt', data: enc.encode('x') }]))).rejects.toThrow(no);
    await expect(html('', { raw: '<w:document>' })).rejects.toThrow(no);
    await expect(html('', { raw: `<!--${' '.repeat(9000)}--><!DOCTYPE d [<!ENTITY a "aaaa">]><d>&a;</d>` })).rejects.toThrow(no);
    await expect(html('', { raw: '<!DOCTYPE d [<!ENTITY a "aaaa">]><d>&a;</d>' })).rejects.toThrow(no);
  });
  it('says so when a compressed part is damaged', async () => {
    const zip = await zipDeflate(files(P(r('words '.repeat(200)))));
    const at = new TextDecoder('latin1').decode(zip).indexOf('word/document.xml') + 'word/document.xml'.length;
    await expect(docxToHtml(zip.map((b, i) => (i >= at && i < at + 20 ? 0xff : b)))).rejects.toThrow('The .docx file is damaged.');
  });
  it('does not call a good file damaged when the browser cannot unpack it', async () => {
    const zip = await zipDeflate(files(P(r('words '.repeat(200)))));
    vi.stubGlobal('DecompressionStream', class { constructor() { throw new TypeError('Unsupported compression format'); } });
    try {
      await expect(docxToHtml(zip)).rejects.toThrow('This browser cannot unpack compressed files.');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('opens in an editor that was given no docx module, in one undo step, and reports it', async () => {
    const e = new Editor({ element: document.body.appendChild(document.createElement('div')), content: '<p>before</p>', plugins: defaultPlugins });
    const seen: unknown[] = [];
    e.on('import', (x: unknown) => seen.push(x));
    const buf = zipStore(files(P(r('after'), '<w:jc w:val="center"/>')));
    expect(await e.importDocx(buf.buffer as ArrayBuffer)).toEqual([]);
    expect(e.getHTML()).toContain('after');
    expect(e.view.state.doc.firstChild!.attrs.align).toBe('center');
    expect(seen).toEqual([{ format: 'docx', warnings: [] }]);
    e.execute('undo');
    expect(e.getHTML()).toContain('before');
    e.destroy();
  });
});
