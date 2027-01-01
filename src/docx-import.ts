/**
 * Reads a Word document (.docx) into the editor, with no library: the zip reader of `zip.ts`, the browser's XML parser, and the parts of
 * WordprocessingML that have a counterpart in the editor. What has none is left out and named in the returned warnings.
 *
 * The result is built as DOM nodes, never as HTML text, so words in the file cannot become markup. It then goes through the editor's
 * schema like any pasted HTML.
 */
import type { Editor } from './editor';
import { isSafeHref } from './url';
import { openZip, type ZipLimits } from './zip';

const NOT_DOCX = 'This is not a .docx file.';
const TOO_MUCH = 'The .docx file unpacks to too much data to open safely.';
const MAX_DOCX_BYTES = 50 * 1024 * 1024;
const MAX_UNZIPPED_DOCX = 120 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const LIMITS: ZipLimits = { maxTotal: MAX_UNZIPPED_DOCX, maxEntries: 20000, maxRatio: 1000, message: TOO_MUCH };

/**
 * A small file can unpack to gigabytes (a zip bomb). The sizes the archive declares for its entries are read from the central
 * directory before anything is inflated; a file that declares too much, or squeezes any entry more than 1000 to 1, is refused.
 */
export function checkZipBomb(b: Uint8Array): void {
  if (b.length < 22) throw new Error(NOT_DOCX);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error(NOT_DOCX);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_DOCX);
    const csize = v.getUint32(p + 20, true); const usize = v.getUint32(p + 24, true);
    total += usize;
    if (total > MAX_UNZIPPED_DOCX || (usize > 1_000_000 && usize / Math.max(1, csize) > 1000)) throw new Error(TOO_MUCH);
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
}

function toArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

/** Replace the editor content with a .docx file's content (undoable). Returns a message for each kind of content that was left out. */
export async function importDocx(editor: Editor, source: Blob | ArrayBuffer): Promise<string[]> {
  const size = source instanceof ArrayBuffer ? source.byteLength : source.size;
  if (size > MAX_DOCX_BYTES) throw new Error(`The .docx file is too large (${Math.round(size / 1048576)} MB; the limit is ${MAX_DOCX_BYTES / 1048576} MB).`);
  const bytes = new Uint8Array(source instanceof ArrayBuffer ? source : await toArrayBuffer(source));
  const nodes = editor.schema.nodes;
  const { html, warnings } = await docxToHtml(bytes, { footnotes: !!nodes.footnote, pageBreaks: !!nodes.page_break, tasks: !!nodes.task_list });
  editor.replaceHTML(html);
  return warnings;
}

/** What the editor that receives the result can hold; anything else is written in plain HTML. */
export interface DocxTarget { footnotes?: boolean; pageBreaks?: boolean; tasks?: boolean }

/** The body of a .docx file as HTML, without an editor. */
export async function docxToHtml(bytes: Uint8Array, target: DocxTarget = {}): Promise<{ html: string; warnings: string[] }> {
  checkZipBomb(bytes);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open .docx files.');
  const reader = new Reader(openZip(bytes, LIMITS), target);
  try {
    return { html: await reader.read(), warnings: reader.warnings() };
  } catch (e) {
    throw e instanceof TypeError ? new Error('The .docx file is damaged.') : e; // what the browser throws for data it cannot inflate
  }
}

// ---- XML helpers. Elements are matched by local name: the strict form of the format uses other namespaces for the same elements.

const kids = (el: Element | null | undefined, name?: string): Element[] => {
  const out: Element[] = [];
  for (let c = el?.firstElementChild ?? null; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
  return out;
};
const kid = (el: Element | null | undefined, ...path: string[]): Element | null => {
  let at: Element | null = el ?? null;
  for (const name of path) at = kids(at, name)[0] ?? null;
  return at;
};
const find = (el: Element, name: string): Element[] => [...el.getElementsByTagNameNS('*', name)];
function attr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  const quick = el.getAttribute(`w:${name}`);
  if (quick !== null) return quick;
  for (const a of Array.from(el.attributes)) if (a.localName === name) return a.value;
  return null;
}
const val = (el: Element | null | undefined, ...path: string[]): string | null => attr(kid(el, ...path), 'val');
/** An on/off property: `<w:b/>` is on, `<w:b w:val="0"/>` is off, and a missing element says nothing. */
const toggle = (props: Element | null, name: string): boolean | null => {
  const el = kid(props, name);
  if (!el) return null;
  return !/^(0|false|off|none)$/i.test(attr(el, 'val') ?? '');
};
const int = (s: string | null | undefined): number | null => { const n = parseInt(s ?? '', 10); return Number.isFinite(n) ? n : null; };

function parseXml(text: string): Document {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(NOT_DOCX); // no entities, so nothing can expand
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(NOT_DOCX);
  return doc;
}

// ---- symbol fonts: the file stores a letter, the font draws a sign

const SYMBOL_FROM_A = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ', SYMBOL_FROM_a = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
const SYMBOL: Record<number, string> = { 0xa3: '≤', 0xa5: '∞', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb0: '°', 0xb1: '±', 0xb3: '≥', 0xb4: '×', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xc5: '⊕', 0xc6: '∅', 0xc7: '∩', 0xc8: '∪', 0xce: '∈', 0xd2: '®', 0xd3: '©', 0xd4: '™', 0xd6: '√', 0xe5: '∑', 0xf2: '∫' };
const WINGDINGS: Record<number, string> = { 0x28: '☎', 0x2a: '✉', 0x4a: '☺', 0x4c: '☹', 0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x75: '◆', 0x76: '❖', 0x9f: '•', 0xa7: '▪', 0xa8: '◻', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑' };
function symbol(font: string, code: number): string | null {
  const c = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  if (/^symbol$/i.test(font)) {
    if (c >= 0x41 && c <= 0x5a) return SYMBOL_FROM_A[c - 0x41];
    if (c >= 0x61 && c <= 0x7a) return SYMBOL_FROM_a[c - 0x61];
    return SYMBOL[c] ?? (c >= 0x20 && c < 0x40 ? String.fromCharCode(c) : null);
  }
  if (/^wingdings$/i.test(font)) return WINGDINGS[c] ?? null;
  return code >= 0xe000 && code <= 0xf8ff ? null : String.fromCharCode(code); // a private code of some other font means nothing here
}

// ---- pictures

/** The picture type by its first bytes, for the types a browser shows. Word also holds EMF, WMF and TIFF, which it does not. */
function pictureType(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b[0] === 0x89 && at(1, 'PNG')) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (at(0, 'GIF8')) return 'gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  if (at(0, 'BM') && b.length > 26) return 'bmp';
  return null;
}
function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---- the reader

interface Rel { type: string; target: string; external: boolean }
interface Style { name: string; basedOn: string | null; pPr: Element | null; rPr: Element | null }
interface Level { format: string; start: number; text: string; style: string | null }
interface Numbering { key: string; levels: Map<number, Level> }
interface ListPlace { level: number; numbering: Numbering; def: Level }
interface Field { url: string | null; code: string; result: boolean }
/** Paragraphs become blocks one by one; consecutive list paragraphs are nested into the lists that are still open. */
interface OpenList { level: number; key: string; kind: string; el: HTMLElement; item: HTMLElement | null }
interface Out { into: HTMLElement; lists: OpenList[] }

const LIST_TYPE: Record<string, string> = { lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' };
const ALIGN: Record<string, string> = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };

class Reader {
  /** Nothing in this document loads or runs: it has no window. */
  private readonly dom = document.implementation.createHTMLDocument('');
  private readonly notes = new Set<string>();
  private rels = new Map<string, Rel>();
  private styles = new Map<string, Style>();
  private abstracts = new Map<string, Map<number, Level>>();
  private nums = new Map<string, Numbering>();
  private counters = new Map<string, number[]>();
  private pictures = new Map<string, string | null>();
  private fields: Field[] = [];
  private footnoteText = new Map<string, string>();
  private footnoteList: string[] = [];
  /** Text boxes met inside a paragraph; they follow it as blocks. */
  private boxes: Element[] = [];
  /** The start of a paragraph whose end mark was deleted in Word: it belongs to the next one. */
  private carried: Node[] = [];

  constructor(private zip: ReturnType<typeof openZip>, private target: DocxTarget) {}

  warnings(): string[] { return [...this.notes]; }
  private warn(message: string): void { this.notes.add(message); }

  private el(tag: string, attrs: Record<string, string> = {}): HTMLElement {
    const e = this.dom.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  async read(): Promise<string> {
    const main = await this.findMain();
    const doc = await this.part(main);
    const body = kid(doc?.documentElement, 'body');
    if (!body) throw new Error(NOT_DOCX);
    this.rels = await this.relations(main);
    const related = (type: string) => [...this.rels.values()].find((r) => !r.external && r.type.endsWith(`/${type}`))?.target ?? '';
    this.readStyles(await this.part(related('styles')));
    this.readNumbering(await this.part(related('numbering')));
    this.readNotes('footnote', await this.part(related('footnotes')));
    this.readNotes('endnote', await this.part(related('endnotes')));
    await this.loadPictures(body);

    const root = this.el('div');
    this.blocks(body, { into: root, lists: [] });
    if (this.footnoteList.length) {
      const list = root.appendChild(this.el('ol'));
      for (const text of this.footnoteList) list.appendChild(this.el('li')).appendChild(this.el('p')).textContent = text;
    }
    return root.innerHTML;
  }

  // ---- parts of the package

  private async part(path: string): Promise<Document | null> {
    const text = path ? await this.zip.read(path) : null;
    return text === null ? null : parseXml(text.replace(/^\ufeff/, ''));
  }

  private async relations(path: string): Promise<Map<string, Rel>> {
    const slash = path.lastIndexOf('/');
    const dir = path.slice(0, slash + 1);
    const out = new Map<string, Rel>();
    const doc = await this.part(`${dir}_rels/${path.slice(slash + 1)}.rels`);
    for (const r of kids(doc?.documentElement, 'Relationship')) {
      const external = r.getAttribute('TargetMode') === 'External';
      const raw = r.getAttribute('Target') ?? '';
      const steps: string[] = [];
      if (!external) for (const s of (raw.startsWith('/') ? raw : dir + raw).split('/')) { if (s === '..') steps.pop(); else if (s && s !== '.') steps.push(s); }
      out.set(r.getAttribute('Id') ?? '', { type: r.getAttribute('Type') ?? '', target: external ? raw : steps.join('/'), external });
    }
    return out;
  }

  private async findMain(): Promise<string> {
    const root = [...(await this.relations('')).values()].find((r) => r.type.endsWith('/officeDocument'));
    return root && this.zip.size(root.target) !== null ? root.target : 'word/document.xml';
  }

  private readStyles(doc: Document | null): void {
    for (const s of kids(doc?.documentElement, 'style')) {
      this.styles.set(attr(s, 'styleId') ?? '', { name: val(s, 'name') ?? '', basedOn: val(s, 'basedOn'), pPr: kid(s, 'pPr'), rPr: kid(s, 'rPr') });
    }
  }

  /** A style and the styles it is based on, nearest first. */
  private chain(id: string | null): Style[] {
    const out: Style[] = [];
    for (let s = id ? this.styles.get(id) : undefined; s && !out.includes(s); s = s.basedOn ? this.styles.get(s.basedOn) : undefined) out.push(s);
    return out;
  }

  private readNumbering(doc: Document | null): void {
    const root = doc?.documentElement;
    const level = (l: Element): Level => ({ format: val(l, 'numFmt') ?? 'decimal', start: int(val(l, 'start')) ?? 0, text: val(l, 'lvlText') ?? '', style: val(l, 'pStyle') });
    const linked = new Map<string, string>(); // a list that takes its levels from a numbering style
    for (const a of kids(root, 'abstractNum')) {
      const id = attr(a, 'abstractNumId') ?? '';
      this.abstracts.set(id, new Map(kids(a, 'lvl').map((l) => [int(attr(l, 'ilvl')) ?? 0, level(l)])));
      const link = val(a, 'numStyleLink');
      if (link) linked.set(id, link);
    }
    const nums = new Map(kids(root, 'num').map((n) => [attr(n, 'numId') ?? '', n]));
    for (const [id, n] of nums) {
      let abstract = val(n, 'abstractNumId') ?? '';
      const style = linked.get(abstract);
      const via = style ? nums.get(val(this.styles.get(style)?.pPr, 'numPr', 'numId') ?? '') : undefined;
      if (via) abstract = val(via, 'abstractNumId') ?? abstract;
      const levels = new Map(this.abstracts.get(abstract));
      let own = false; // lists that share a definition go on counting together, unless one restarts
      for (const o of kids(n, 'lvlOverride')) {
        const at = int(attr(o, 'ilvl')) ?? 0;
        const full = kid(o, 'lvl');
        const start = int(val(o, 'startOverride'));
        const base = full ? level(full) : levels.get(at);
        if (base) levels.set(at, start === null ? base : { ...base, start });
        if (start !== null) own = true;
      }
      this.nums.set(id, { key: own ? `n${id}` : `a${abstract}`, levels });
    }
  }

  private readNotes(kind: 'footnote' | 'endnote', doc: Document | null): void {
    for (const n of kids(doc?.documentElement, kind)) {
      if (/separator/i.test(attr(n, 'type') ?? '')) continue;
      const text = find(n, 'p').map((p) => this.plain(p)).filter(Boolean).join(' ');
      this.footnoteText.set(`${kind}:${attr(n, 'id')}`, text);
    }
  }

  private plain(p: Element): string {
    return find(p, 'r').filter((r) => !this.isDeleted(r)).flatMap((r) => kids(r)).map((c) => (c.localName === 't' ? c.textContent ?? '' : c.localName === 'tab' || c.localName === 'br' ? ' ' : '')).join('').trim();
  }

  private isDeleted(el: Element): boolean {
    for (let p = el.parentElement; p && p.localName !== 'p'; p = p.parentElement) if (p.localName === 'del' || p.localName === 'moveFrom') return true;
    return false;
  }

  /** Pictures are unpacked before the document is walked, so that the walk itself needs no waiting. */
  private async loadPictures(body: Element): Promise<void> {
    const ids = new Set([...find(body, 'blip').map((b) => attr(b, 'embed')), ...find(body, 'imagedata').map((i) => attr(i, 'id'))]);
    const byPart = new Map<string, string | null>();
    for (const id of ids) {
      const rel = id ? this.rels.get(id) : undefined;
      if (!id || !rel || rel.external) continue;
      if (!byPart.has(rel.target)) {
        const size = this.zip.size(rel.target);
        const data = size !== null && size <= MAX_IMAGE_BYTES ? await this.zip.readBytes(rel.target) : null;
        const type = data && pictureType(data);
        byPart.set(rel.target, type ? `data:image/${type};base64,${base64(data!)}` : null);
      }
      this.pictures.set(id, byPart.get(rel.target) ?? null);
    }
  }

  // ---- blocks

  private blocks(parent: Element, out: Out): void {
    for (const c of kids(parent)) {
      switch (c.localName) {
        case 'p': this.paragraph(c, out); break;
        case 'tbl': this.flush(out); out.lists = []; this.table(c, out.into); break;
        case 'sdt': this.blocks(kid(c, 'sdtContent') ?? c, out); break;
        case 'customXml': case 'ins': case 'moveTo': this.blocks(c, out); break;
        case 'altChunk': this.warn('A document embedded in this one was left out.'); break;
        case 'AlternateContent': { const branch = this.branch(c); if (branch) this.blocks(branch, out); break; }
      }
    }
    if (parent.localName === 'body' || parent.localName === 'tc') this.flush(out);
  }

  /** A carried start with no paragraph after it to join. */
  private flush(out: Out): void {
    const nodes = this.carried.splice(0);
    if (nodes.length) out.into.appendChild(this.el('p')).append(...nodes);
  }

  /** Word writes newer content twice, with a fallback for older readers. Only one of the two may be read. */
  private branch(alternate: Element): Element | null {
    const known = (e: Element) => ['blip', 'txbxContent', 'imagedata'].some((n) => find(e, n).length > 0);
    return kids(alternate, 'Choice').find(known) ?? kid(alternate, 'Fallback') ?? kid(alternate, 'Choice');
  }

  private paragraph(p: Element, out: Out): void {
    const pPr = kid(p, 'pPr');
    const styleId = val(pPr, 'pStyle');
    const styles = this.chain(styleId);
    const content = this.el('div');
    content.append(...this.carried.splice(0));
    this.inline(p, content);
    const boxes = this.boxes.splice(0);
    if (kid(pPr, 'rPr', 'del')) this.carried = [...content.childNodes];
    else this.place(content, pPr, styleId, styles, out);
    for (const box of boxes) { out.lists = []; this.blocks(box, out); }
  }

  private place(content: HTMLElement, pPr: Element | null, styleId: string | null, styles: Style[], out: Out): void {
    const pages = content.querySelectorAll('[data-page-break]').length > 0;
    const empty = !content.textContent && !content.querySelector('img, sup, br');
    const heading = this.headingLevel(styleId, styles);
    const place = heading ? null : this.listPlace(pPr, styleId, styles);
    const number = place && !(empty && !pages) ? this.count(place) : 0;
    if (empty && !pages) {
      // an empty paragraph is spacing in Word; one with only a line under it is how Word draws a horizontal rule
      const border = kid(pPr, 'pBdr');
      if (border && /^(single|double|thick|dotted|dashed)/.test(val(border, 'bottom') ?? '') && !kid(border, 'left') && !kid(border, 'top')) { out.lists = []; out.into.append(this.el('hr')); }
      return;
    }
    const jc = [pPr, ...styles.map((s) => s.pPr)].map((x) => val(x, 'jc')).find((x) => x !== null);
    const align = ALIGN[jc ?? ''];
    const quote = !heading && !place && styles.some((s) => /^(intense )?quote$/i.test(s.name));
    const block = () => { const b = this.el(heading ? `h${heading}` : 'p'); if (align) b.style.textAlign = align; return b; };

    const made: HTMLElement[] = [];
    let current = block();
    for (const n of [...content.childNodes]) {
      if ((n as Element).hasAttribute?.('data-page-break')) { if (current.hasChildNodes()) made.push(current); made.push(n as HTMLElement); current = block(); } else current.append(n);
    }
    if (current.hasChildNodes()) made.push(current);

    if (place) { const item = this.listItem(place, number, out); item.append(...made); return; }
    out.lists = [];
    if (quote) {
      const last = out.into.lastElementChild;
      (last?.localName === 'blockquote' ? last : out.into.appendChild(this.el('blockquote'))).append(...made);
    } else out.into.append(...made);
  }

  /** By the name of the style, not its id: the id is translated (a Word in Indonesian writes `Judul1`), the stored name is not. */
  private headingLevel(id: string | null, styles: Style[]): number {
    for (const s of styles) {
      if (/^toc heading$/i.test(s.name)) return 0; // the title over a table of contents looks like a heading but is not part of the outline
      const m = /^heading ([1-9])$/i.exec(s.name); if (m) return Math.min(6, Number(m[1]));
    }
    const m = styles.length ? null : /^heading([1-9])$/i.exec(id ?? '');
    return m ? Math.min(6, Number(m[1])) : 0;
  }

  // ---- lists

  private listPlace(pPr: Element | null, styleId: string | null, styles: Style[]): ListPlace | null {
    const all = [pPr, ...styles.map((s) => s.pPr)].map((x) => kid(x, 'numPr'));
    const id = all.map((x) => val(x, 'numId')).find((x) => x !== null);
    const numbering = id && id !== '0' ? this.nums.get(id) : undefined;
    if (!numbering) return null;
    // a style names the list and the list names the style of each level
    const byStyle = [...numbering.levels].find(([, l]) => l.style && l.style === styleId)?.[0];
    const level = int(val(all[0], 'ilvl')) ?? byStyle ?? int(all.map((x) => val(x, 'ilvl')).find((x) => x !== null)) ?? 0;
    const def = numbering.levels.get(level);
    return def && def.format !== 'none' ? { level, numbering, def } : null;
  }

  /** The number this paragraph carries. Word keeps counting when a list is interrupted by other text. */
  private count({ level, numbering, def }: ListPlace): number {
    const at = this.counters.get(numbering.key) ?? [];
    at[level] = at[level] === undefined ? def.start : at[level] + 1;
    at.length = level + 1;
    this.counters.set(numbering.key, at);
    return at[level];
  }

  private listItem({ level, numbering, def }: ListPlace, number: number, out: Out): HTMLElement {
    const box = /^[☐☑☒]$/.exec(def.text)?.[0];
    const task = def.format === 'bullet' && !!box && !!this.target.tasks;
    const kind = task ? 'task' : def.format === 'bullet' ? 'bullet' : def.format;
    while (out.lists.length && out.lists[out.lists.length - 1].level > level) out.lists.pop();
    let top = out.lists[out.lists.length - 1];
    if (top?.level === level && (top.kind !== kind || (kind !== 'task' && top.key !== numbering.key))) { out.lists.pop(); top = out.lists[out.lists.length - 1]; }
    if (top?.level !== level) {
      const el = this.el(kind === 'task' || kind === 'bullet' ? 'ul' : 'ol');
      if (task) el.setAttribute('data-task-list', '');
      if (el.localName === 'ol') {
        if (number !== 1) el.setAttribute('start', String(number));
        if (LIST_TYPE[def.format]) el.setAttribute('type', LIST_TYPE[def.format]);
      }
      (top?.item ?? out.into).append(el);
      top = { level, key: numbering.key, kind, el, item: null };
      out.lists.push(top);
    }
    top.item = top.el.appendChild(this.el('li', task ? { 'data-task': '', 'data-checked': String(box !== '☐') } : {}));
    return top.item;
  }

  // ---- tables

  private table(tbl: Element, into: HTMLElement): void {
    const body = this.el('tbody');
    const open = new Map<number, HTMLTableCellElement>(); // by column: the cell a vertical merge goes on with
    let heading = true;
    const rows = (parent: Element): Element[] => kids(parent).flatMap((c) => (c.localName === 'tr' ? [c] : c.localName === 'sdt' ? rows(kid(c, 'sdtContent') ?? c) : c.localName === 'customXml' ? rows(c) : []));
    const cells = (parent: Element): Element[] => kids(parent).flatMap((c) => (c.localName === 'tc' ? [c] : c.localName === 'sdt' ? cells(kid(c, 'sdtContent') ?? c) : c.localName === 'customXml' ? cells(c) : []));
    for (const row of rows(tbl)) {
      const trPr = kid(row, 'trPr');
      if (kid(trPr, 'del')) continue;
      heading = heading && toggle(trPr, 'tblHeader') === true;
      const tr = body.appendChild(this.el('tr'));
      let column = int(val(trPr, 'gridBefore')) ?? 0;
      for (const tc of cells(row)) {
        const tcPr = kid(tc, 'tcPr');
        const span = Math.max(1, int(val(tcPr, 'gridSpan')) ?? 1);
        const merge = kid(tcPr, 'vMerge');
        const above = merge && attr(merge, 'val') !== 'restart' ? open.get(column) : undefined;
        if (above) above.rowSpan += 1;
        else {
          const td = tr.appendChild(this.el(heading ? 'th' : 'td')) as HTMLTableCellElement;
          if (span > 1) td.colSpan = span;
          this.blocks(tc, { into: td, lists: [] });
          if (!td.hasChildNodes()) td.append(this.el('p'));
          if (merge) open.set(column, td); else open.delete(column);
        }
        column += span;
      }
    }
    if (body.hasChildNodes()) into.appendChild(this.el('table')).append(body);
  }

  // ---- text

  private inline(parent: Element, into: HTMLElement): void {
    for (const c of kids(parent)) {
      switch (c.localName) {
        case 'r': this.run(c, into); break;
        case 'hyperlink': {
          const rel = this.rels.get(attr(c, 'id') ?? '');
          this.inline(c, this.link(rel?.external ? rel.target + (attr(c, 'anchor') ? `#${attr(c, 'anchor')}` : '') : null, into));
          break;
        }
        case 'fldSimple': this.inline(c, this.link(this.fieldUrl(attr(c, 'instr') ?? ''), into)); break;
        case 'sdt': this.inline(kid(c, 'sdtContent') ?? c, into); break;
        case 'ins': case 'moveTo': case 'smartTag': case 'customXml': case 'dir': case 'bdo': this.inline(c, into); break;
        case 'AlternateContent': { const branch = this.branch(c); if (branch) this.inline(branch, into); break; }
        case 'oMath': case 'oMathPara': this.warn('Equations were left out.'); break;
      }
    }
  }

  private link(url: string | null, into: HTMLElement): HTMLElement {
    return url && isSafeHref(url) ? into.appendChild(this.el('a', { href: url })) : into;
  }

  private fieldUrl(code: string): string | null {
    const m = /^\s*HYPERLINK\s+(?:"([^"]*)"|([^\s\\"]+))/i.exec(code);
    return m ? m[1] ?? m[2] : null;
  }

  private run(r: Element, into: HTMLElement): void {
    const rPr = kid(r, 'rPr');
    const props = [rPr, ...this.chain(val(rPr, 'rStyle')).map((s) => s.rPr)];
    const on = (name: string) => props.map((x) => toggle(x, name)).find((x) => x !== null) === true;
    const url = this.fields.filter((f) => f.result && f.url).pop()?.url ?? null;
    const raised = props.map((x) => val(x, 'vertAlign')).find((x) => x !== null);
    const inLink = !!into.closest('a');
    const tags = [on('b') && 'strong', on('i') && 'em', on('u') && !inLink && !(url && isSafeHref(url)) && 'u', (on('strike') || on('dstrike')) && 's', raised === 'superscript' && 'sup', raised === 'subscript' && 'sub'].filter((t): t is string => !!t); // (the line under a link is part of how Word draws links)
    // The formatted element is made when text needs it, and again after a picture, a note or a page break, which sit beside it.
    let open: HTMLElement | null = null;
    const text = (...nodes: (string | Node)[]) => {
      if (!open) {
        open = this.link(inLink ? null : url, into);
        for (const tag of tags) open = open.appendChild(this.el(tag));
      }
      open.append(...nodes);
    };
    this.runContent(r, text, () => { open = null; return into; });
  }

  private runContent(r: Element, text: (...nodes: (string | Node)[]) => void, beside: () => HTMLElement): void {
    for (const c of kids(r)) {
      switch (c.localName) {
        case 't': text(c.textContent ?? ''); break;
        case 'tab': case 'ptab': text('\t'); break;
        case 'noBreakHyphen': text('\u2011'); break;
        case 'softHyphen': text('\u00ad'); break;
        case 'cr': text(this.el('br')); break;
        case 'br': {
          const type = attr(c, 'type');
          if (type === 'page') { if (this.target.pageBreaks) this.pageBreak(beside()); } else if (type !== 'column') text(this.el('br'));
          break;
        }
        case 'sym': {
          const sign = symbol(attr(c, 'font') ?? '', parseInt(attr(c, 'char') ?? '', 16));
          if (sign) text(sign); else this.warn(`Some signs of the font ${attr(c, 'font') ?? '(none)'} were left out.`);
          break;
        }
        case 'fldChar': {
          const type = attr(c, 'fldCharType');
          const field = this.fields[this.fields.length - 1];
          if (type === 'begin') this.fields.push({ url: null, code: '', result: false });
          else if (type === 'separate' && field) { field.result = true; field.url = this.fieldUrl(field.code); } else if (type === 'end') this.fields.pop();
          break;
        }
        case 'instrText': { const field = this.fields[this.fields.length - 1]; if (field) field.code += c.textContent ?? ''; break; }
        case 'footnoteReference': case 'endnoteReference': this.footnote(`${c.localName.replace('Reference', '')}:${attr(c, 'id')}`, beside()); break;
        case 'drawing': case 'pict': case 'object': this.drawing(c, beside()); break;
        case 'AlternateContent': { const branch = this.branch(c); if (branch) this.runContent(branch, text, beside); break; }
      }
    }
  }

  /** A mark for the paragraph to be divided at; it sits directly in the paragraph, outside any formatting or link. */
  private pageBreak(paragraph: HTMLElement): void {
    (paragraph.closest('a')?.parentElement ?? paragraph).append(this.el('div', { 'data-page-break': '' }));
  }

  private footnote(id: string, into: HTMLElement): void {
    const text = this.footnoteText.get(id);
    if (text === undefined) return;
    if (this.target.footnotes) { into.append(this.el('sup', { 'data-footnote': text })); return; }
    this.footnoteList.push(text);
    into.appendChild(this.el('sup')).textContent = `[${this.footnoteList.length}]`;
  }

  private drawing(d: Element, into: HTMLElement): void {
    const boxes = find(d, 'txbxContent').filter((b) => !this.inFallback(b, d));
    const inBox = (e: Element) => boxes.some((b) => b.contains(e));
    this.boxes.push(...boxes.filter((b) => !boxes.some((o) => o !== b && o.contains(b))));
    const pictures = [...find(d, 'blip').map((e) => ({ e, id: attr(e, 'embed') })), ...find(d, 'imagedata').map((e) => ({ e, id: attr(e, 'id') }))].filter(({ e }) => !inBox(e) && !this.inFallback(e, d));
    if (!pictures.length && !boxes.length && !(d.localName === 'pict' && !find(d, 'shape').length)) this.warn('A chart or drawing was left out.');
    for (const { id } of pictures) {
      const src = id ? this.pictures.get(id) : null;
      if (!src) { this.warn('A picture was left out: it is linked instead of embedded, too large, or of a type browsers do not show.'); continue; }
      const about = find(d, 'docPr')[0];
      const alt = about ? about.getAttribute('descr') || about.getAttribute('title') : find(d, 'shape')[0]?.getAttribute('alt');
      const wide = pictures.length === 1 ? Math.round(Number(find(d, 'extent')[0]?.getAttribute('cx')) / 9525) : 0; // 9525 units to a pixel
      into.append(this.el('img', { src, ...(alt ? { alt } : {}), ...(wide > 0 ? { width: String(wide) } : {}) }));
    }
  }

  private inFallback(e: Element, root: Element): boolean {
    for (let p = e.parentElement; p && p !== root; p = p.parentElement) if (p.localName === 'Fallback') return true;
    return false;
  }
}
