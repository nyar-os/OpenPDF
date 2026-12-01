# OpenPDF agent reference

Concise command, flag, report and failure reference for agents driving
`open-pdf`. Every flag below is declared in `src/cli.ts`; report fields come
from `src/types.ts`.

## Discovery

Start with the capability matrix instead of assuming support:

```bash
open-pdf capabilities
```

The matrix covers `engine`, the PDF format entry (`structures`, `filters` and
image colour spaces), `operations`, `checks` and `renderers`. Every entry is
`supported`, `partial` or `unsupported`. Notable current values: `extractText`
is `partial`, all `renderers` are `unsupported`, and
`formats.pdf.structures.encrypted` is `unsupported`.

Use `open-pdf <command> --help` for the localized help text of one command.

## Usage lines

```text
open-pdf capabilities
open-pdf open <file> [--print]
open-pdf inspect <file> | --stdin
open-pdf outline <file> [--depth <n>]
open-pdf metadata <file>
open-pdf merge <file...> -o <out> [--title <text>] [--pages <ranges>...] [--overwrite]
open-pdf split <file> -o <out-dir> (--ranges <list> | --every <count> | --parts <count>)
open-pdf split-bookmarks <file> -o <out-dir>
open-pdf arrange <file> -o <out> [--order <list>] [--remove <list>] [--rotate <degrees>]
open-pdf delete-pages <file> --pages <list> -o <out> [--overwrite]
open-pdf duplicate-pages <file> --pages <list> [--times <count>] -o <out> [--overwrite]
open-pdf insert-pages <file> --insert <file> (--after <page> | --before <page>) [--pages <ranges>] -o <out> [--overwrite]
open-pdf insert-blank-pages <file> (--after <page> | --before <page>) [--count <count>] [--size <size>] -o <out> [--overwrite]
open-pdf replace-pages <file> --pages <list> --insert <file> [--source-pages <ranges>] -o <out> [--overwrite]
open-pdf interleave-pages <file> --second <file> -o <out> [--overwrite]
open-pdf reverse-pages <file> [--pages <list>] -o <out> [--overwrite]
open-pdf swap-pages <file> --pages <list> --with <list> -o <out> [--overwrite]
open-pdf move-pages <file> --pages <list> (--after <page> | --before <page>) -o <out> [--overwrite]
open-pdf extract-pages <file> --pages <list> -o <out> [--overwrite]
open-pdf rotate <file> --pages <list> --degrees <90|180|270> -o <out> [--overwrite]
open-pdf set-page-boxes <file> --pages <list> --box <l,b,r,t> -o <out> [--overwrite]
open-pdf set-metadata <file> -o <out> [--title <text>] [--author <text>] [--subject <text>] [--keywords <text>] [--creator <text>] [--producer <text>]
open-pdf clear-metadata <file> -o <out>
open-pdf bookmarks <file> -o <out> --bookmark "Title:Page" [--bookmark "Title:Page"...] [--depth <level>]
open-pdf fill-form <file> -o <out> --set Name=Value [--set Name=Value...]
open-pdf create -o <out> --page <text> [--page <text>...] [--title <text>] [--page-size <size>] [--font <name>] [--font-size <pt>] [--margin <pt>] [--align <align>] [--author <text>] [--subject <text>] [--keywords <text>] [--creator <text>] [--page-numbers] [--overwrite]
open-pdf stamp <file> -o <out> --text <text> [--position <position>] [--font <name>] [--font-size <pt>] [--rotation <degrees>] [--opacity <value>] [--color <hex>] [--pages <list>]
open-pdf stamp-page-numbers <file> --pages <list> [--start <number>] [--format <text>] [--position <center|top|bottom>] -o <out> [--overwrite]
open-pdf extract-text <file> [--pages <list>] | --stdin
open-pdf search <file> <query> [--limit <n>] [--pages <list>] [--ignore-case] [--whole-word] [--skip <n>]
open-pdf extract-images <file> [--pages <list>] | --stdin -o <out-dir> [--name <stem>]
open-pdf extract-links <file>
```

`-o` is `--out` everywhere except `split` and `extract-images`, where it is
`--out-dir`.

`open` is the only reader entry this build ships: it hands the file to the
platform viewer (`cmd /C start`, `open` or `xdg-open`). There is no bundled PDF
GUI or page-thumbnail editor yet; `--print` reports the command without
launching it, which is the useful form on servers and in tests.

## Recommended workflows

Keep the CLI for short, one-shot tasks: `create`, `open`, `inspect`, `merge`,
`extract-text` and `search`. Anything that selects pages by a rule, fills several
form fields, applies a batch crop or stamp, or needs a review step belongs in a
TypeScript script built on `new OpenPDF()`. The CLI still accepts those commands
for compatibility, but new agents should compose the SDK instead.

```ts
import { OpenPDF } from '@wae/open-pdf';

const pdf = new OpenPDF({ overwrite: true });

// Assemble: create a cover, drop unwanted pages, then merge in rule order.
const cover = await pdf.create({
    out: 'build/cover.pdf',
    title: 'Q4 report',
    pages: ['Q4 report', 'Prepared for ACME'],
});
const body = await pdf.arrange('raw.pdf', 'build/body.pdf', { remove: [1, 2, 8] });
const merged = await pdf.merge([cover.path, body.path], 'build/report.pdf');

// Fill fields, crop the first pages and stamp every page.
await pdf.fillForm(merged.path, 'build/filled.pdf', { Customer: 'ACME', Approved: true });
await pdf.setPageBoxes('build/filled.pdf', '1-3', [18, 18, 594, 774], 'build/cropped.pdf');
await pdf.stamp('build/cropped.pdf', 'build/final.pdf', {
    text: 'Draft {page}/{pages}',
    position: 'footer',
    opacity: 0.5,
});

// Reopen the result: the report proves the file is readable after writing.
const info = await pdf.inspect('build/final.pdf');
console.log(info.pages, info.metadata.title);
```

Run `tsx build.ts` (or the project's TypeScript runner) from a directory that
contains the input PDFs. Failure codes such as `session/argument-invalid` or
`io/exists` are stable and worth branching on.

The workflow above exists verbatim as
[`projects/packages/open-pdf/examples/report-workflow.ts`](../projects/packages/open-pdf/examples/report-workflow.ts):
it builds its own cover, body and AcroForm fixtures, asserts the page order
after a selection-free `reversePages`, reports `filled` and `missing` field
names and reopens the stamped delivery. CI runs it against the real engine via
`pnpm --filter @wae/open-pdf run example` after `build:test`.

## Flag values

- `<list>` page ranges are 1-based and comma-separated, for example `1-3,5`.
  Each part is `N` or `N-M` with `N <= M`. Out-of-range bounds are rejected; no
  operation truncates silently.
- `--every` must be a positive integer.
- `--parts` splits into exactly that many files, balancing pages so earlier
  files take the remainder; it must be between `1` and the page count.
- `split-bookmarks` cuts at the top-level outline entries: each level-one
  bookmark starts a new file and pages before the first bookmark form their
  own file. A document without top-level bookmarks, or a bookmark whose
  destination does not resolve to a page of the document, fails with
  `session/argument-invalid` before anything is written.
- `--times` on `duplicate-pages` is the number of copies written for each
  selected page, between `2` and `100`; the default is `2`.
- `--insert` on `insert-pages` and `replace-pages` is the PDF whose pages are
  used. On `insert-pages` `--pages` optionally selects one-based source pages
  (e.g. `3,1`) and inserts them in that order; without it every page is used.
  `--after` is the one-based page of the target the inserted pages follow; `0`
  puts them before the first page and the target page count appends them.
  `--after` and `--before` are mutually exclusive; `--before` is a one-based
  page and inserts the pages in front of it, and the `after` field in the
  report is the resolved zero-based insertion point.
  On `replace-pages` the pages named by `--pages` are
  removed and the replacement pages take the position of the first removed
  page. `--source-pages` on `replace-pages` optionally selects one-based pages
  of `--insert` in that order; without it every page is used.
  `--count` on `insert-blank-pages` is `1`-`100` and defaults to `1`; its
  `--after` and `--before` are mutually exclusive, `--after 0` and
  `--before 1` both put the blanks before the first page, and the report shows
  the resolved `after` anchor.
  `--size` accepts the same names as `create --page-size`, and without it the
  blanks take the geometry of the source's first page.
  page, so the page count changes by `replacementPages - removed`.
- `--second` on `interleave-pages` is the PDF whose first page follows the
  first page of the input, and so on; when one document runs out, the
  remaining pages of the longer one are appended in order.
- `--order` and `--remove` are comma-separated page numbers. When both are
  given, removal runs first and `--order` must list every surviving page once.
- `--pages` and `--with` on `swap-pages` must select the same number of pages
  and must not share a page; the first page of each list trade places, and so
  on, while every other page keeps its position.
- `--pages` on `reverse-pages` is a 1-based range list; those pages trade places
  while every other page keeps its position, and omitting it reverses the whole
  document.
- `--pages` on `move-pages` is a 1-based range list; `--after` names the
  one-based page the selection follows and `--before` names the page it should
  precede, the two are mutually exclusive, `0` / `1` move it to the front and an
  anchor inside the selection is rejected. Moved pages keep their relative order.
- `--rotate` on `arrange` and `--degrees` on `rotate` are clockwise and must be
  `90`, `180` or `270`. The CLI rejects other degrees on `rotate`; pass only
  supported values to `arrange`.
- `--box` is exactly four finite numbers, `left,bottom,right,top` in points. It
  writes `/CropBox` on the selected pages and leaves `/MediaBox` unchanged.
- `--bookmark` is `Title:Page`, split at the last colon, so titles may contain
  colons. At least one entry is required. `--depth` is a non-negative integer
  applied to every entry in the call; the default is `0`.
- `--set` is `Name=Value`, split at the first `=`, so values may contain `=`.
  At least one entry is required. The exact values `true` and `false` become
  booleans; everything else is a string.
- `--page` on `create` is repeatable and at least one is required. A `|` inside
  one `--page` value becomes a newline; there is no escape for a literal pipe.
- `--page-size` accepts `a3`, `a4`, `a5`, `letter`, `legal`, `tabloid` or
  `WIDTHxHEIGHT`. The default is Letter.
- `--font` accepts `helvetica`, `helvetica-bold`, `times`, `times-bold`,
  `courier` or `courier-bold`.
- `--font-size` and `--margin` are numbers. Body font size is `6..144`.
- `--align` is `left`, `center` or `right`.
- `--position` on `stamp` accepts `center` (default), `top`/`header` or
  `bottom`/`footer`.
- Stamp `--rotation` is `-180..180` and applies to a centered stamp. `--opacity`
  is `0..1`, defaulting to `0.3` centered and `0.6` otherwise. `--color` is
  `#RGB` or `#RRGGBB`. `{page}` and `{pages}` are substituted per page.
  `--pages` defaults to every page.
- `stamp-page-numbers` numbers only the selected `--pages`: the first is
  `--start` (default `1`) and every following page counts up, so the last
  number is `start + pages - 1`. `--format` accepts `{page}` and `{pages}`
  (default `{page} of {pages}`) and is resolved against that sequence, not the
  source page numbers. `--position` is `center`, `top` or `bottom` and defaults
  to `bottom`.
- `--title` on `merge` replaces `/Title` in the output information dictionary.
- `--pages` on `merge` is positional: repeat it once per input to keep only those one-based ranges from that file, e.g. `--pages 3,1 --pages 2-4`. Inputs past the last `--pages` keep every page. A selection that preserves the original order merges directly; any other order is projected first, so `3,1` writes page 3 before page 1.
- `set-metadata` keeps a field's source value when the flag is omitted; an
  empty string removes the field.
- `clear-metadata` copies every page and empties every standard `/Info` field,
  keeping the catalog, pages and outlines. It always replaces an existing output,
  like `set-metadata`.
- `--name` on `extract-images --stdin` sets the output file stem and defaults to
  `stdin`; it is ignored for path input.
- `--pages` on `extract-images` keeps only the selected pages; images are named
  after their source page and `--pages` is rejected with `--stdin`.

## Reports

Default output is human-readable. The hidden global `--json` switch writes
exactly one `wae.cli-result/v0` envelope to stdout:

```json
{ "schema": "wae.cli-result/v0", "ok": true, "data": {} }
```

Failures use `{ "schema": "wae.cli-result/v0", "ok": false, "error": { "code": "...", "message": "..." } }`.

Report shapes:

| Command | Shape |
|---|---|
| `capabilities` | `{ engine, formats, operations, checks, renderers }` |
| `inspect` | `{ label, version, pages, encrypted, metadata, pageSizes, bookmarks, formFields, warnings }` |
| `outline` | `{ path, pages, count, maxDepth, bookmarks: [{ title, depth }] }` |
| `metadata` | `{ path, pages, metadata }` |
| `merge` | `{ path, pages, bytes, sources }`; each source reports `{ path, pages, selected, ranges }` |
| `split` | `{ documents: [{ path, pages }] }` |
| `split --parts` | `{ outDir, parts, pages, documents: [{ path, pages }] }` |
| `split-bookmarks` | `{ outDir, pages, parts, boundaries: [{ title, page }], documents: [{ path, pages }] }` |
| `arrange` | `{ path, pages }` |
| `delete-pages` | `{ path, pages, removed, bytes }` |
| `duplicate-pages` | `{ path, pages, sourcePages, duplicated, times }` |
| `insert-pages` | `{ path, pages, sourcePages, insertedPages, sourceInsertPages, selectedPages, insert, after }` |
| `insert-blank-pages` | `{ path, pages, sourcePages, insertedPages, after }` |
| `replace-pages` | `{ path, pages, sourcePages, replaced, replacementPages, sourceInsertPages, selectedPages, insert }` |
| `interleave-pages` | `{ path, pages, first, firstPages, second, secondPages }` |
| `reverse-pages` | `{ path, pages, sourcePages, reversed }` |
| `swap-pages` | `{ path, pages, sourcePages, swapped, with }` |
| `move-pages` | `{ path, pages, sourcePages, moved, after }` |
| `extract-pages` | `{ path, pages, kept, removed, bytes }` |
| `rotate` | `{ path, pages, rotated, bytes }` |
| `set-page-boxes` | `{ path, pages, cropped, bytes }` |
| `set-metadata` | `{ path, pages, metadata }` |
| `clear-metadata` | `{ path, pages, metadata }`, with every standard field `null` |
| `bookmarks` | `{ path, pages, bookmarks }` |
| `fill-form` | `{ path, filled, missing, pages }` |
| `create` | `{ path, pages, bytes }` |
| `stamp` | `{ path, pages, pagesStamped, bytes }` |
| `stamp-page-numbers` | `{ path, pages, numbered, start, last, format, position }` |
| `extract-text` | `{ pages, sourcePages?, selected?, markdown, losses: [{ code, page, message }] }` |
| `search` | `{ path, query, matchCase, wholeWord, skip, limit, pages, sourcePages?, selected?, lines, truncated, hits, losses }` |
| `extract-images` | `[{ page, index, name, width, height, filter, path, loss? }]` (`page` is the source page when `--pages` is used) |
| `extract-links` | `{ path, pages, count, links: [{ page, rect, uri, destination }] }` |

Nested values:

- `metadata`: `title`, `author`, `subject`, `keywords`, `creator`, `producer`,
  `creationDate`, `modDate`; each is a string or `null`.
- `pageSizes[]`: `{ widthPt, heightPt, rotation }`.
- `bookmarks[]` from `inspect` and `outline`: `{ title, depth }`, where `depth`
  is one-based and top-level entries are `1`. `outline` also reports `count`
  and `maxDepth` (`0` for a document without an outline). Pass `--depth <n>`
  (SDK `outline(path, { depth })`) to drop entries nested deeper than `n`;
  `count` and `maxDepth` are recomputed from the surviving entries.
- `formFields[]`: `{ name, type, value, readOnly, required }`, where `name` is
  the fully qualified `/T` chain and `type` is `Tx`, `Btn`, `Ch`, `Sig` or
  `null`.
- Extracted images with an empty `path` were skipped; `loss` explains why.
- `search` hits are `{ line, column, start, end, match, text }`. `line` and
  `column` are one-based, `start` and `end` are byte offsets within `text`, and
  matching is case-sensitive on the extracted Markdown unless `--ignore-case`
  (SDK `matchCase: false`) is set, which compares ASCII letters only while
  offsets still name the authored line. `--whole-word` (SDK `wholeWord: true`)
  accepts only matches whose neighbouring characters are not letters, digits or
  underscores, so `invoice` matches in `an invoice.` but not in `invoices`.
  `--skip <n>` (SDK `skip`) discards that many accepted matches first, so
  paging through results keeps stable offsets. `truncated` is `true`
  when more matches exist beyond `limit` (default 100, clamped to 1-500).
  `--pages` projects the selection the same way as `extract-text --pages`, so
  `hits` report lines within that projection while `sourcePages` and `selected`
  name the source pages.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. |
| `1` | Command failure, including validation performed inside a handler. |
| `2` | Parse failure: unknown command or unknown option. Missing required flags are validated by the command and exit `1`. |
| `3` | Capability failure (interactive prompt unavailable). Not used by these commands. |
| `4` | Canceled prompt. Not used by these commands. |
| `5` | Action required. Not used by these commands. |

## Stable error codes

SDK operations throw `OpenPdfError` with one of these codes; the CLI relays the
same code in JSON mode and in its human diagnostic:

| Code | Typical cause |
|---|---|
| `session/argument-invalid` | Malformed page list, page number or operation argument. |
| `format/invalid` | Input is not a readable PDF. |
| `format/unsupported` | Format family is not supported. |
| `io/read` | Input could not be read. |
| `io/write` | Output could not be written. |
| `io/exists` | Output exists and overwrite was not allowed. |
| `capability/not-implemented` | The native addon is absent or the operation is not implemented. |
| `binding/failure` | A local or upstream failure outside the contract; keeps `reason` and, when known, the original `code`. |

`OpenPdfError` cannot be built with a free code: product code calls typed factories (`argumentInvalid`, `formatInvalid`, `formatUnsupported`, `ioRead`, `ioWrite`, `ioExists`, `notImplemented`, `bindingFailure`), and the binding path goes through `fromWire`, which validates a known code against its frozen payload, sends an unknown code or a malformed payload to `binding/failure`, and never parses the message for a code.

On the Rust side, `open-pdf-core::ServiceError` exposes typed constructors (`io_read`, `format_invalid`, `io_exists`, `argument_invalid`). The free code pair is crate-private and reserved for forwarding an engine failure unchanged.

CLI-side validation uses `open-pdf.cli.*` diagnostic codes and exits `1`:
`input-required` (path and `--stdin` combined, or neither), `stdin-empty`,
`inputs-required`, `out-required`, `file-required`, `split-args`,
`arrange-args`, `pages-args`, `degrees-args`, `box-args`, `bookmark-args`,
`set-args`, `page-required`, `create-style`, `stamp-args`, `insert-args`,
`after-args` and `image-dir-required`.

## Standard input

Only `inspect`, `extract-text` and `extract-images` accept `--stdin`. A path and
`--stdin` are mutually exclusive. Standard input is read to the end as raw PDF
bytes; empty input fails with `open-pdf.cli.stdin-empty`. Writers and
transformations never read from stdin, and `split` always reads a path.
`extract-text --pages` needs a path: standard input cannot be paginated.

## Overwrite rules

`--overwrite` exists only on `merge`, `delete-pages`, `duplicate-pages`,
`insert-pages`, `insert-blank-pages`, `replace-pages`, `interleave-pages`, `reverse-pages`,
`swap-pages`, `stamp-page-numbers`, `extract-pages`, `rotate`,
`set-page-boxes` and `create`. The default is off.
When a guarded output already exists and overwrite is not allowed, the operation
fails with `io/exists`; nothing is replaced in place.

`split`, `split-bookmarks`, `arrange`, `set-metadata`, `clear-metadata`,
`bookmarks`, `fill-form` and `stamp` expose
no overwrite flag. In the SDK, `new OpenPDF({ overwrite: true })` supplies the
default for `merge`, `deletePages`, `duplicatePages`, `insertPages`,
`insertBlankPages`, `replacePages`, `interleavePages`, `reversePages`, `swapPages`,
`stampPageNumbers`, `keepPages`, `rotatePages`,
`setPageBoxes` and `create`; the remaining methods do not accept an overwrite
argument.

## Guardrails

- Encrypted PDFs are rejected; no decryption path exists.
- There is no page rendering, rasterization or SVG output. PNG files produced
  by `extract-images` are re-encoded embedded images, not rendered pages.
- JPEG payloads are written unchanged only when they begin with the SOI marker;
  `/JBIG2Decode`, `/CCITTFaxDecode` and `/JPXDecode` are reported as losses.
- PNG encoding covers 8-bit DeviceGray and DeviceRGB only.
- Created documents use base-14 fonts; custom font embedding is not available.
- Forms are read for inspection and text/boolean values can be filled. There is
  no JavaScript execution and no digital signature support.
- Text extraction is `partial`: always read `losses` and report them rather than
  presenting the output as complete.
- Malformed or truncated input returns a stable error code; there is no
  best-effort repair beyond a linear scan.
- Check `capabilities` before relying on an operation, and treat every reported
  `loss` or `warning` as part of the result.
