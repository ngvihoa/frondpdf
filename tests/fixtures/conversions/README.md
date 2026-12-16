# Conversion fixtures

Use these inputs with the conversion tickets below. The generated samples contain fictional data. The PDF/A reference pair comes from the veraPDF corpus.

| Ticket | Inputs | Expected checks |
| --- | --- | --- |
| [#18 PDF to TXT and Markdown](https://github.com/ngvihoa/frondpdf/issues/18) | [text-layout.pdf](text-layout.pdf), [scan-only.pdf](scan-only.pdf) | Preserve the accents in “Nguyễn Ánh, Đà Nẵng, cà phê.” On page 2, read LEFT-1 to LEFT-3 before RIGHT-1 to RIGHT-3, even though the drawing operations alternate between columns. The scan has zero extractable text and exercises the OCR message. |
| [#19 WebP and AVIF](https://github.com/ngvihoa/frondpdf/issues/19) | [transparent.webp](transparent.webp), [landscape.avif](landscape.avif), [text-layout.pdf](text-layout.pdf), [animated.webp](animated.webp), [animated.avif](animated.avif) | Import a 180 × 120 WebP with transparent, translucent and opaque pixels and a 480 × 300 AVIF. Export PDF pages as WebP in the expected page order. The two-frame images exercise the animation message. |
| [#20 HEIC and TIFF to PDF](https://github.com/ngvihoa/frondpdf/issues/20) | [portrait.heic](portrait.heic), [two-pages.tiff](two-pages.tiff) | Decode a 300 × 480 HEIC photo fixture. The TIFF expands to a 430 × 540 portrait page followed by a 540 × 360 landscape page. |
| [#21 Extract embedded images](https://github.com/ngvihoa/frondpdf/issues/21) | [image-assets.pdf](image-assets.pdf), [embedded-photo.jpg](embedded-photo.jpg) | Extract the 480 × 300 JPEG at original dimensions and compare its encoded bytes against the supplied reference. The 180 × 120 graphic has an alpha mask. The vector circle and page text are separate from both images. |
| [#22 TXT and Markdown to PDF](https://github.com/ngvihoa/frondpdf/issues/22) | [vietnamese.txt](vietnamese.txt), [structured.md](structured.md) | Preserve accents and line breaks in the UTF-8 text. Check headings, bullets, code blocks and a small table in the Markdown sample. |
| [#23 PDF tables to CSV and XLSX](https://github.com/ngvihoa/frondpdf/issues/23) | [table-input.pdf](table-input.pdf), [table-expected.csv](table-expected.csv) | Extract four columns and three data rows. Preserve numeric quantities, the zero and Vietnamese labels. The expected CSV exercises commas, quotes and an inert export of the literal `=1+1`. In XLSX that cell should have string type. |
| [#24 PDF to editable DOCX](https://github.com/ngvihoa/frondpdf/issues/24) | [text-layout.pdf](text-layout.pdf), [scan-only.pdf](scan-only.pdf) | Export the first page as editable paragraphs and check the accents. Use page 2 to measure two-column behavior and use the scan to check the OCR requirement. |
| [#25 PDF to PowerPoint](https://github.com/ngvihoa/frondpdf/issues/25) | [text-layout.pdf](text-layout.pdf) | Expect three image slides, in source order. The first two PDF pages are portrait and the third is landscape. Inspect placement for clipping or stretching on a common slide size. |
| [#26 Local HTML to PDF](https://github.com/ngvihoa/frondpdf/issues/26) | [print-input.html](print-input.html) | Preserve Vietnamese text, the embedded logo and the page break. Record zero requests to the deliberately unavailable `example.invalid` image URL while converting. |
| [#27 Office to PDF](https://github.com/ngvihoa/frondpdf/issues/27) | [office-input.docx](office-input.docx), [office-input.xlsx](office-input.xlsx), [office-input.pptx](office-input.pptx) | DOCX has a table, image and explicit second page. XLSX has two sheets, formulas whose total is 204,000, a date and text ID `00123`. PPTX has two slides, a title and an image. |
| [#28 PDF to PDF/A-2b](https://github.com/ngvihoa/frondpdf/issues/28) | [pdfa-2b-pass.pdf](pdfa-2b-pass.pdf), [pdfa-2b-fail.pdf](pdfa-2b-fail.pdf), [text-layout.pdf](text-layout.pdf), [scan-only.pdf](scan-only.pdf) | Use the pass/fail pair to check that veraPDF distinguishes the reference files under profile 2b. Use the two synthetic inputs to exercise text-based and image-only conversion. |

## Regenerate the synthetic inputs

Install ReportLab, Pillow with WebP and AVIF enabled, pillow-heif, python-docx, openpyxl and python-pptx in an isolated Python environment. Run the generator with a directory containing `DejaVuSans.ttf` and `LICENSE_DEJAVU`, such as Matplotlib's `mpl-data/fonts/ttf` directory. The font license accompanies the embedded subsets.

```sh
python tests/fixtures/conversions/generate.py /path/to/dejavu-font-directory
```

## PDF/A references

The two PDFs are byte-for-byte copies of upstream cases, saved with shorter filenames. The expected results are the corpus labels. [veraPDF corpus, CC BY 4.0](https://github.com/veraPDF/veraPDF-corpus/blob/bb75f4f0073d9350dfd058c0162a367e6fadf25e/README.md)

| Local file | Upstream case | SHA-256 |
| --- | --- | --- |
| `pdfa-2b-pass.pdf` | [6-1-12-t01-pass-a](https://github.com/veraPDF/veraPDF-corpus/blob/bb75f4f0073d9350dfd058c0162a367e6fadf25e/PDF_A-2b/6.1%20File%20structure/6.1.12%20Permissions/veraPDF%20test%20suite%206-1-12-t01-pass-a.pdf) | `f389929bb730a7f0dab85a7179c76fc7f4cfc4a1f1f1210d2acc05d8dd99bf6b` |
| `pdfa-2b-fail.pdf` | [6-1-12-t01-fail-a](https://github.com/veraPDF/veraPDF-corpus/blob/bb75f4f0073d9350dfd058c0162a367e6fadf25e/PDF_A-2b/6.1%20File%20structure/6.1.12%20Permissions/veraPDF%20test%20suite%206-1-12-t01-fail-a.pdf) | `0057747592de6553dd1c861d916b1e08d705e6c6b22a7bc2849758903393ff67` |
