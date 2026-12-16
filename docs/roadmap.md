# FrondPDF roadmap

Each feature has a GitHub issue with scope, acceptance criteria, and current status.

| Order | Feature | First deliverable | GitHub issue |
| --- | --- | --- | --- |
| Next | PDF pages to images | Export selected pages as PNG or JPG at a chosen resolution, with ZIP for multiple pages. | [#1](https://github.com/ngvihoa/frondpdf/issues/1) |
| Next | Page numbering | Preview and add page numbers in final export order, with a starting number and placement. | [#2](https://github.com/ngvihoa/frondpdf/issues/2) |
| Next | Watermarks | Preview a text or image watermark with position, opacity, and page selection controls. | [#3](https://github.com/ngvihoa/frondpdf/issues/3) |
| Then | Compress existing scans | Compress image-heavy PDFs, measure the output, and retain selectable text and vector content on supported pages. | [#4](https://github.com/ngvihoa/frondpdf/issues/4) |
| Then | Vietnamese OCR | Add a searchable text layer to selected scan pages with Vietnamese support, progress, and cancellation. | [#5](https://github.com/ngvihoa/frondpdf/issues/5) |
| Compatibility work | Fill existing forms | Fill standard AcroForm fields and verify saved values in another viewer. | [#6](https://github.com/ngvihoa/frondpdf/issues/6) |
| Compatibility work | Password-protected PDFs | Open PDFs with a known password and optionally protect an export. Verify compatibility and keep passwords out of draft storage. | [#7](https://github.com/ngvihoa/frondpdf/issues/7) |
| Compatibility work | Permanent redaction | Remove sensitive text or image content from marked areas, then verify the content is absent from the output. | [#8](https://github.com/ngvihoa/frondpdf/issues/8) |
| Compatibility work | Certificate-based signing | Sign with a user-supplied certificate and independently verify signature integrity. | [#9](https://github.com/ngvihoa/frondpdf/issues/9) |

All features should work with English and Vietnamese controls, process documents on-device, and preserve the default in-memory session. The compatibility items need fixture-based verification before release, particularly for redaction, encryption, and signatures.

## Conversion backlog

The [conversion fixtures](../tests/fixtures/conversions/README.md) map each ticket to sample files and expected results for testing.

Acrobat, Smallpdf, and iLovePDF all offer conversion between PDF and Office formats. PDF24 also covers plain text, Markdown, more image formats, embedded image extraction, and PDF/A. FrondPDF already imports JPG and PNG and renders complete PDF pages to JPG or PNG. The first additions extend those image workflows and expose the text already present in PDF pages. [Adobe Acrobat](https://www.adobe.com/acrobat/online/file-converter.html) · [Smallpdf](https://smallpdf.com/pdf-tools) · [iLovePDF](https://www.ilovepdf.com/) · [PDF24](https://tools.pdf24.org/en/all-tools)

| Priority | Conversion | First deliverable | GitHub issue |
| --- | --- | --- | --- |
| Shipped | PDF to TXT and Markdown | Preview and export UTF-8 text from selected pages, with heading and bullet inference in Markdown. Scanned pages without a text layer need offline OCR [#5](https://github.com/ngvihoa/frondpdf/issues/5). | [#18](https://github.com/ngvihoa/frondpdf/issues/18) |
| Shipped | WebP and AVIF imports, WebP export | Create PDFs from still WebP and AVIF images and export selected pages as WebP where the browser supports encoding. | [#19](https://github.com/ngvihoa/frondpdf/issues/19) |
| First | Extract embedded images | Download the images inside a PDF at their stored dimensions, with ZIP for multiple images. | [#21](https://github.com/ngvihoa/frondpdf/issues/21) |
| Next | HEIC and TIFF to PDF | Convert phone photos and multipage TIFF scans, preserving orientation and page order. | [#20](https://github.com/ngvihoa/frondpdf/issues/20) |
| Next | TXT and Markdown to PDF | Paginate UTF-8 content with Vietnamese fonts and common Markdown formatting. | [#22](https://github.com/ngvihoa/frondpdf/issues/22) |
| Next | PDF tables to CSV and XLSX | Preview and export simple tables from text-based pages. | [#23](https://github.com/ngvihoa/frondpdf/issues/23) |
| Next | PDF to PowerPoint | Place one PDF page image on each slide and preserve the selected page order. | [#25](https://github.com/ngvihoa/frondpdf/issues/25) |
| Later | PDF to DOCX | Rebuild editable text for simple single-column documents and document layout limitations. | [#24](https://github.com/ngvihoa/frondpdf/issues/24) |
| Later | Local HTML to PDF | Preview and print static files with self-contained assets. | [#26](https://github.com/ngvihoa/frondpdf/issues/26) |
| Prototype | Office to PDF | Measure fidelity and browser resource use starting with DOCX, then assess XLSX and PPTX. | [#27](https://github.com/ngvihoa/frondpdf/issues/27) |
| Prototype | PDF to PDF/A-2b | Determine which source files can yield valid archival output, verified with veraPDF. | [#28](https://github.com/ngvihoa/frondpdf/issues/28) |

PDF.js exposes text items for extraction, which gives TXT a direct implementation path. DOCX and tables need to reconstruct reading order and structure from page content. WebP export needs an encoding check because canvas can fall back to PNG. A PDF/A release needs independent conformance checks for its declared profile. [PDF.js text API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html) · [Canvas encoding](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob) · [veraPDF validation](https://docs.verapdf.org/validation/)
