# FrondPDF roadmap

This is the proposed implementation order. Each feature has its own GitHub issue with scope and acceptance criteria. Use the issues to track progress.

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

Start with **PDF pages to images**, which can build on the existing PDF preview renderer. Compression for existing scan PDFs extends the current image compression, which applies when creating pages from JPG and PNG inputs.

All features should work with English and Vietnamese controls, process documents on-device, and preserve the default in-memory session. The compatibility items need fixture-based verification before release, particularly for redaction, encryption, and signatures.
