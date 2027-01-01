# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/). Before 1.0.0 minor versions could contain breaking changes. From 1.0.0 on, only a major version may break the public API (see "Stability and versioning" in the README); changes are listed under "Changed" or "Removed".

## Unreleased

- A damaged .docx is reported as damaged on Node 20 too, and a browser that cannot unpack compressed files now says so instead of calling a good file damaged.

## 1.6.0 - 2027-01-01

- **Opening a .docx needs no package any more.** `editor.importDocx(file)` works without the `docx` loader and without `mammoth`, which is no longer a peer dependency. New in the result: alignment, the width of pictures, page breaks, footnotes as footnotes, task lists, heading styles based on other heading styles, merge fields, and lists that go on with the right number after other text. Pictures that are linked instead of embedded are never fetched. The returned messages changed: they name what was left out (equations, charts, pictures of other types) and no longer list unknown styles.
- **EPUB export needs no package any more.** `jszip` is no longer a peer dependency, and `PdfEpub()` exports books without `loadEpub`, which still works.
- Both need `CompressionStream` / `DecompressionStream` with `deflate-raw`: Chrome 103, Firefox 113, Safari 16.4, Node 20.12. Without it an EPUB is written uncompressed, and a compressed .docx gives an error.

## 1.5.0 - 2027-01-01

- **Formatting that survives printing and PDF renderers.** Column widths, set by dragging, are written as CSS (`width`) next to `data-colwidth`, and a CSS width is read back, so a table keeps its columns in a PDF, in an e-mail and after a server-side HTML cleaner. A manual page break carries its own break style and is recognised by its class (`wy-manual-break`) alone.
- **Table borders and vertical alignment.** Commands `tableBorder('none' | '1px solid #000000' | '')` (the selected cells, or the whole table) and `cellVerticalAlign('top' | 'middle' | 'bottom' | '')`, a `tableBorder` toolbar list and two entries in the table's right-click menu. Borders and alignment in pasted or saved HTML are kept. Cells without borders show a dashed guide while editing.
- **Font sizes in points.** `createFonts({ sizes: FONT_SIZES_PT })` replaces `Fonts` for documents that are printed. Any size from 1 to 400 px or pt in the text is now kept; before, sizes outside the list were dropped.
- **Fix: after a page break or a horizontal line the cursor moves on.** At the end of a document it stayed before the break, so the next words landed on the wrong page; now a new paragraph follows and typing continues there.
- The right-click menu can be translated (`menu.<English label>`); the table, clipboard and selection entries have Indonesian labels.

## 1.4.1 - 2026-10-27

- **Fix: dialogs opened outside an editor were transparent.** The colour variables lived on the editor, so `askDialog`, the file manager and the image editor opened on `document.body` had no background. A dialog on a root outside any editor now carries its own variables, following the nearest `data-theme` or the system light/dark setting. Inside an editor nothing changes.
- **Demos: "Show the full code".** Every demo page now has complete, copy-ready examples next to the short snippet: the files for npm and Vite (`index.html`, `src/main.js`, the install command) and a single HTML file that loads wysiwygido from a CDN with the version pinned. Each example is checked by a test (valid JavaScript, only names the package exports) and by `scripts/run-full-examples.mjs`, which runs them in a browser.

## 1.4.0 - 2026-10-25

- **Presentation: PowerPoint (.pptx) import and export.** File menu entries "Open .pptx…" and "Download as PowerPoint (.pptx)"; `toPptx()` and `loadPptx(file)`; an `import` event (`{ slides, skipped }`). Strict zip and XML reader (size, entry count and compression limits, no DOCTYPE or entities, path checks); everything read goes through `cleanDeck`.

- **Spreadsheet: merged cells, conditional formats and charts.** Merge, merge across and unmerge (the selection, the arrow keys, the editor and printing treat a merge as one cell); conditional formatting with highlight rules, top and bottom, above and below average, duplicates, blanks, errors, data bars, colour scales and formula rules, and a rules list; column, line and pie charts you can move, resize, edit and delete. All saved in the workbook, followed through inserted and deleted rows and columns, undoable, limited in number (2,000 merges, 100 rules and 50 charts per sheet) and checked when loaded. New API: `merge`, `unmerge`, `addConditionalFormat`, `clearConditionalFormats`, `addChart`, `removeChart`.

## 1.3.0 - 2026-10-25

- **Security audit, second part**: pasted HTML can no longer carry tracked-change authors, mention ids or comment ids; an embed from the page's own origin never gets `allow-same-origin`; `encryptedDraftStore`, `deriveDraftKey` and `IndexedDBDraftStore.clear()` for drafts on shared computers; a regex replacement keeps lookbehind and anchors (`$1` is expanded from the match as found); adding a comment finds its words again across bold or italic runs; rejected pictures and unreadable files are reported (`image-rejected`, `error`, `import` events, no more silent failures); pictures over 25 MB are refused; optional peers `katex >=0.18.2`, `mermaid >=12.1.0`, `vue >=3.5.0`; `publint` and `attw` are pinned in `check:package`.
- **Security audit** (OWASP Top 10, ASVS, NIST SP 800-53 SI-10 / SSDF). Fixed: mutation XSS through the version comparison and other markup that keeps SVG or MathML (the cleaners now remove `style`, `noscript`, `template`, `mglyph`, `annotation-xml` and re-parse until the output is stable); the Source view could change a read-only document; a Word paste with thousands of conditional comments and a find-and-replace pattern such as `(a|a)+$` froze the tab; Markdown import and the image view accepted `//host`, `ftp:` and `smb:` addresses; `/\host` and `/<tab>/host` passed the link check; a header or footer could close the print `<style>` and run script (the print frame is sandboxed now too); `.docx` import had no limit on the unpacked size (zip bomb) and `.docx` export wrote control characters that make Word call the file corrupt, and `file:` and `smb:` links; the Markdown code fence could be closed by the code itself; file-name checks missed `evil.exe.`, double extensions, direction overrides and many script types; colours, fonts, table backgrounds, image widths and presence colours from collaborators are re-checked when drawn; an offline draft without comments no longer breaks a restore; a data-table column called `constructor` no longer counts as filtered. Spreadsheet and presentation: CSV export neutralises formula text, the formula engine has no regular-expression functions and a work budget, `A:A`-style wildcards cannot backtrack, a CSV of 150,000 rows imports, pictures are capped (file, pixels, deck), text dropped into a slide is plain text, print frames are sandboxed. Server: `CREATE_KEY`, `CREATE_LIMIT`, `MAX_DOCS`, `TRUST_PROXY` and `HOST` from the environment, a commenter can no longer delete or rewrite others' comments (and the role is re-checked inside the lock), a malformed URL is a 400, the WebSocket checks the origin when none is configured; the example API checks Host and Origin, keeps its version after a restart and writes through a unique temporary file. Dependencies: `markdown-it` 15.0.3 (a quadratic-time link-reference bug), `vite` 8.3.5, `dompurify` override; `pnpm audit` now reports one low advisory, in a development-only path.

- **Spreadsheet** (`wysiwygido/spreadsheet`, `createSpreadsheet`): an Excel-style spreadsheet with formulas, formats, sheets, sort, filter, fill, freeze panes, undo, CSV, a formula bar and the menus as a classic ribbon or a floating card. The formula engine is new: about 400 Excel functions, TRUE/FALSE, arrays, dynamic arrays that spill, `LET`, other-sheet references, whole columns, Excel date serials and `TEXT` formats. The formula editor above the grid (name box list, cancel and confirm, `fx` function list, a field that expands, suggestions and syntax hint) can be shown or hidden, and `menu` takes `'classic'`, `'floating'`, `'menubar'`, `'formula'` or `'none'`. Editor tables keep their own, older behaviour (comparisons give 1 and 0, `^` goes right to left) and now also understand `$A$1`, `COUNTIF`, `SUMIF`, `MEDIAN`, `COUNTA`, `AND`, `OR`, `NOT`, `LEN`, `UPPER`, `LOWER`, `TRIM`, `LEFT`, `RIGHT`, `MOD`, `INT`, `POWER` and `PRODUCT` too.
- **Presentation** (`wysiwygido/presentation`, `createPresentation`): a PowerPoint-style slide editor with layouts, themes, text boxes, shapes and pictures, transitions, a slide show with a presenter view, and export to JSON or a web page. Same two menu looks.

- Floating menu: the `floating` option puts the toolbar (or ribbon) in a rounded card with a soft shadow, a header (document name, save status from `Autosave`, your own controls) and a menu bar with File, Edit, View, Insert and Format drop-downs. Exports `FloatingBar`, `defaultFloatingMenus`.

- A numbered or bulleted heading now has the collapse arrow too (left of the number); it hides what follows inside its list item.

- Added: the **Tab key** (`TabKey`, in `defaultPlugins`). Tab used to move the focus out of the editor. Now it indents a paragraph or heading (Shift+Tab takes it back), moves to the next table cell (and adds a row after the last one), and keeps its list and code block behaviour. Escape, then Tab, still moves the focus on, so keyboard users are not trapped. Not active in a read-only editor; leave the plugin out to keep the browser's behaviour.

- Added: **picture styles**, like the gallery in Word: 28 looks for an image (frames, shadows, rounded and oval shapes, soft edges, diagonal corners, tilt and perspective, reflections, metal frames) in a gallery in the Picture tab and in the right-click menu, with Clear Style. Command `pictureStyle(id | null)`; `PICTURE_STYLES` lists them. Only the id is stored (`data-picture-style`), the CSS comes from a fixed table. Word and Markdown export write the picture without the effects; Firefox does not draw the reflections.
- Fixed: the number or bullet of a list item that starts with a heading was as small as body text; it now takes the heading's size and weight.
- Changed: a long ribbon menu (such as the gallery) scrolls inside the editor instead of being cut off by its edge.

## 1.2.1

- Fixed: bullets and numbering did nothing on a heading (the "Bulleted list" and "Numbered list" buttons, and the commands). A list item had to start with a paragraph, so a heading could not be wrapped. An item may now start with a heading, which keeps its heading style and gets the bullet or number (numbered headings, as in Word); turning the list off gives the heading back, and switching between bullets and numbers works. Word export writes such an item with the heading style and the numbering.

## 1.2.0

- Added: **collapsible headings** (`CollapsibleHeadings`, in `defaultPlugins`): an arrow in the margin of every top-level heading hides the text under it up to the next heading of the same or a higher level, like Word. Commands `toggleHeadingFold`, `collapseHeadings`, `expandHeadings`, `showHeadingLevel(n)`; right-click menu, ribbon (View → Headings) and shortcuts included. The document is not changed and the pages are laid out again without the hidden text.

## 1.1.0

The first release published to npm since 0.4.0: it contains everything in 1.0.0 below plus the following.

- Added: a **browser support** section on the demo site: 17 real browser builds (Chrome / Edge 94 to 141, Firefox 91 to 142, Safari 16.4 to 26) each ran the same 34 checks, and every one passes. The runner is in `scripts/compat` (`probe.cjs`, `run-matrix.sh`, `aggregate.mjs`).
- Fixed: progress bars in a data table (`bar: true`) were wiped out on striped, hovered and selected rows, and under a highlight; the row styles now set only the background colour.
- Fixed: the data table's highlights and bars had no colour in browsers without `color-mix()` (before Chrome 111, Firefox 113, Safari 16.2); they now have plain-colour fallbacks.
- Changed: no longer uses `Object.hasOwn` or `Array.prototype.at`, which lowers the oldest working browsers (Chrome 93 and Safari 15.4 were the floor; the oldest tested builds are now Chrome 94, Firefox 91 and Safari 16.4).
- Added: **add, edit and delete from dialogs** for the data table (`crud` option, in the editor plugin and in `createDataTable`): a "New…" button, Edit and Delete buttons on every row, a confirmation before deleting, and the same in the right-click menu. `onCreate`, `onUpdate` and `onDelete` save to your server first (an error shows in the dialog; the server may return the saved row), and they also work for tables that load rows from a source.
- Added: **a guard by role or permission** for those actions (`crud.user`, `crud.access`, `setUser`, `hasDataTableAccess`): a rule is a role, a permission (`'orders.*'` wildcards), a list, `{ roles, permissions }` or a function that sees the row. Buttons a person may not use are not drawn, and cell editing, the keyboard and the API are refused too. This is a convenience for the interface; enforce the same rules on your server.
- Added: `DataTableRowAction.when` (show a row button only on some rows).
- Changed: the "Table options" dialog is tidier: labelled fields in a grid and the switches grouped under Look, Tools and Rows, each with a short explanation.
- Added: a "Data table" section on the demo site with six new examples (roles, 5,000 rows from a server, budget, stock, directory, import and export).

## 1.0.0

The first stable release. The public API (the exported names, the plugin contract, the stored document formats and the `--wy-*` colour variables) now follows semantic versioning, and tests guard it. New since 0.4.0: the data table and its stand-alone version.

- Added: **data table** (`DataTable` plugin): a block of records with typed columns (text, number, currency, date, yes/no, choice), search, column filters, multi-column sort, paging, cell editing, tick boxes, footer totals, custom toolbar buttons and row actions, right-click and heading menus, keyboard navigation and undo. Export to CSV, Excel (.xlsx, written without a library) and PDF; import from CSV and Excel; convert to and from a regular table; written to Word and Markdown as a table.
- Added: the data table on its own, with no editor: `createDataTable` and `<wysiwyg-data-table>` from the new entry point `wysiwygido/data-table` (it imports no package, checked by the build), with its own undo, themes, change events and right-click menu.
- Added: the data table's stored format is versioned (`v`). A table saved by a newer version is shown but not edited, and is kept exactly as it was.
- Added: rows of a data table may be objects by column key; `createFetchDataSource` and a `GET /api/orders` route in the example server.
- Added: tests that guard the public API (`tests/api-surface.json`) and the stored formats (`tests/formats.test.ts`); a "Stability and versioning" section in the README.
- Changed (data table names, before they were released): types are `DataTable*` (`DataTableOptions` is the plugin's options, `DataTableSettings` the table's own), `formatDataTableCell`, `queryDataTable`; `DataTableContext.editor` is `null` when the table stands alone.
- Added: data table extras: formula columns (own safe parser), highlight rules and data bars (also written to .xlsx and PDF), saved views, openable row details (`DataTable({ detail })`), column resizing by mouse or keyboard, row reordering by drag or Alt+Up/Down, and charts from the rows on screen.
- Fixed: a data table's heading did not stay in view while the table scrolled.
- Added: data table at scale: group by up to three columns with folding and per-group totals, virtual scrolling for long tables without paging, rows loaded page by page from a data source (`DataTable({ sources, onEdit })`, `options.source`), and import of Excel (.xlsx) files read without a library (`dataTableFromFile`).
- Added: data table (`DataTable` plugin): a block of records with typed columns, search, column filters, multi-column sort, paging, cell editing, selection, footer totals, custom toolbar buttons and row actions, right-click and heading menus, and keyboard navigation. Export to CSV, Excel (.xlsx, written without a library) and PDF; import from CSV; convert to and from a regular table. Written to Word and Markdown as a table.

## 0.4.0

- Added: colour themes (`Themes` plugin): light, dark, sepia, ocean, forest, rose, solarized, midnight, nord and high-contrast, a View → Themes menu, `colorTheme` / `cycleColorTheme` / `clearColorTheme` commands, your own theme from a handful of colours, and `<wysiwyg-editor theme="sepia">`.
- Added: the editor emits a `theme` event when Dark Mode or Switch Background changes.

## 0.3.0

- Added: change case (UPPER, lower, toggle, snake_case, camelCase, Title, Sentence, PascalCase, kebab-case) with shortcuts, a Home-tab menu and a right-click submenu; `Shift+F3` cycles.
- Added: cover page (`Cover` plugin, Layout and Insert tabs): a picture over the whole first page, exported to Word anchored to the page.


## 0.2.2

- Added: right-click menu (`ContextMenu`, in the default set) with table, list, link, picture and text-format items, and a `contextMenu(context)` hook for plugins to add their own.
- Added: `addRowBefore`, `addColumnBefore`, `toggleHeaderColumn`, `selectTable`, `selectRow`, `selectColumn`, `distributeColumns`, `listStyle` and `restartNumbering` commands.
- Fixed: a table reduced to one row, one column or one empty cell could not be deleted. Deleting its last row or column now removes the table, and Backspace/Delete in an empty single cell does too.
- Changed: `bulletList` / `orderedList` inside a list of the other kind now convert it instead of lifting out.

## [Unreleased]

## [0.2.1] - 2026-10-11

The first release that includes the 0.2.0 changes below: 0.2.0 itself was never published to npm.

### Fixed
- Tables and lists pasted from Word (and Google Docs) were far too loose: every cell and list item carried the browser's 1em paragraph margins, so a one-line table row was about 70 px tall. Paragraphs inside table cells and list items now have no margin, and cell padding and line height are compact (`--wy-cell-pad-y`, `--wy-cell-pad-x`, `--wy-cell-line-height` adjust them). Spacing set on purpose through the paragraph menu still applies.

## [0.2.0] - 2026-10-06

### Changed (breaking)
- Optional packages are no longer imported by the editor itself. Angular's esbuild builder (and webpack-based builds) failed with `Could not resolve "katex"` (also `mermaid`, `docx`, `mammoth`, `jszip`, `pdfjs-dist`) when those packages were not installed, even though the code only loaded them lazily. Now you pass a loader: `createEditor({ docx: () => import('wysiwygido/docx') })`, `Equations({ katex: () => import('katex') })`, `Mermaid({ mermaid: () => import('mermaid') })`, `PdfEpub({ loadPdf, loadEpub })`. Without one, the feature explains what to add. `pnpm check:optional` fails the build if the main entry ever imports an optional package again.
- Verified in real apps: React, Vue, Svelte (Vite) and Angular 20 builds, plus a no-build page loading the package from a CDN.

### Changed
- Large documents: plugins that derive data from the whole document (captions, table of contents, outline, footnotes, comment anchors) update incrementally instead of rescanning on every keystroke; the word count waits for a pause on big documents; Markdown export is linear. Typing at 10,000 blocks: 33 ms to 1.3 ms per key.

## [0.1.1] - 2026-10-06

### Fixed
- `wysiwygido/package.json` can be imported (it is now listed in `exports`), which tools that read the package version expect.

## [0.1.0] - 2026-10-05 - first public release

The package is named `wysiwygido` (the `wysiwyg-editor` name on npm belongs to another project). Builds are not minified and ship with source maps; your bundler minifies.

A modular rich-text editor on ProseMirror with a plugin architecture. Everything below ships in this release.

### Editing
- Plugin architecture (`EditorPlugin`, `definePlugin`), command registry, events, toolbar layout configuration, Office-style ribbon, balloon toolbar, slash commands, dark mode, i18n (en, id, es, ar) and RTL.
- Text, headings, lists and checklists, tables (merge, split, header, cell colour), images (upload, resize, crop, alt text, captions), links, code blocks with highlighting, footnotes, special characters, format painter, find and replace (regular expressions, whole words), word count, spell check.
- Paged view with header, footer, page numbers, ruler, margins, orientation, page breaks and outline; print with real page setup.
- Columns (2 to 4, column breaks, whole-page columns), captions with cross-references and lists of figures, charts from tables, form fields (checkbox, drop-down, date, text), embedded media (YouTube, Vimeo, OpenStreetMap, custom providers), equations (KaTeX) and diagrams (Mermaid), table formulas, merge fields.
- Restricted editing (locked sections and fill-in regions), templates, mentions, comments with replies and resolve, track changes (suggesting mode), version history with visual compare.

### Collaboration and storage
- Real-time collaboration with Yjs (cursors, per-user undo, presence bar, shared comments), reference server with documents API, share links, permissions and a WebSocket relay, autosave and save-to-endpoint, offline drafts (IndexedDB).
- File manager and image editor.

### Import and export
- `.docx` import and export (native equations, diagrams and charts as pictures, comments, tracked changes, real Word columns), HTML, Markdown, email-safe HTML, PDF import (text), EPUB export, print.

### AI and proofreading
- `AIAssistant` with your own provider: actions, streaming preview, inline suggestions, whole-document review as tracked changes, chat panel.
- Spelling and grammar from a proofreading service (LanguageTool-style) with suggestions and ignore rules.
- Audio and screen recording, dictation.

### Frameworks
- `<wysiwyg-editor>` web component, React, Vue, a Svelte action and a framework-neutral `bindEditor` for Angular and others.

### Quality
- 560+ unit tests (Vitest, jsdom), end-to-end tests in Chromium, Firefox and WebKit (Playwright), axe accessibility and stylesheet contrast checks, Content-Security-Policy on the built demos, hardened server, inert HTML parsing and URL allow-lists.

### Known limitations
See the README section "Known limitations".

[Unreleased]: https://github.com/galihlasahido/wysiwyg-editor/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/galihlasahido/wysiwyg-editor/compare/v0.1.1...v0.2.1
[0.2.0]: https://github.com/galihlasahido/wysiwyg-editor/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/galihlasahido/wysiwyg-editor/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/galihlasahido/wysiwyg-editor/releases/tag/v0.1.0
