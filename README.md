<img src="public/favicon.svg" alt="" width="48" height="48">

# FrondPDF

**Merge, split, and rearrange PDFs in your browser.**

Combine documents and scans, extract the pages you need, or turn images into a PDF. FrondPDF runs in your current tab, with no account or file uploads.

**[Open FrondPDF](https://frondpdf.vercel.app)**

[Split PDF](https://frondpdf.vercel.app/split-pdf/) · [Images to PDF](https://frondpdf.vercel.app/images-to-pdf/) · [PDF to Text](https://frondpdf.vercel.app/pdf-to-text/) · [PDF to Images](https://frondpdf.vercel.app/pdf-to-images/)

## What you can do

- **Combine documents and images.** Drop in PDFs, JPGs, PNGs, or still WebP and AVIF images and assemble them in any order.
- **Open password-protected PDFs.** Enter a known password in your browser. Unlocked working copies stay in the tab, and PDF downloads are saved without password protection.
- **Digitally sign a PDF.** Sign a source PDF with your own RSA certificate and private key in a `.p12` or `.pfx` file, then verify the downloaded signature in a PDF reader.
- **Permanently redact sensitive regions.** Mark areas in a source PDF and download a new copy made from redacted page images.
- **Organize pages.** Preview, reorder, rotate, and remove pages. Sort images by filename with numbers in order, or undo and redo changes before export.
- **Split or extract pages.** Export every page, a selection, or a range such as `1–3, 7`. Download one PDF or a ZIP containing separate PDFs.
- **Make PDFs from images.** Set the paper size, orientation, margins, and placement. Choose full resolution or compress your image pages, then check the download size.
- **Export pages as images.** Choose PNG, JPG, or WebP and a resolution. Download one page as an image or multiple pages as a ZIP in workspace order. WebP export depends on your browser’s encoder.
- **Extract text from PDFs.** Preview and download selected pages as UTF-8 TXT or Markdown. Scanned pages without a text layer require OCR.
- **Number PDF pages.** Choose a position, starting number, and output page range. Preview the placement before downloading.
- **Watermark PDF pages.** Preview a text or PNG/JPG watermark with your chosen placement, opacity, and output page range.
- **Compress an existing scan.** Choose a preset for supported embedded images and compare the actual file sizes. Page size, text, and vector content are retained.

## How it works

1. **Add files** from your device or drag them into the workspace.
2. **Arrange your pages** and preview the result.
3. **Choose a format** and download the result.

FrondPDF opens in English. Switch to [Tiếng Việt](https://frondpdf.vercel.app/vi/) in the header without losing your work. The app supports up to 60 MB per source file, 30 MB per password-protected PDF, 150 MB per session, 600 pages in the workspace, and 32 megapixels per image. Exporting can affect bookmarks, interactive forms, and digital signatures.

## Your files stay in the tab

Once the app has loaded, you can disconnect from the network and still import, edit, and export. By default, reloading or closing the tab discards your workspace. In **Settings**, opt in to **Keep documents when reloading** to save an encrypted draft on this device. Use **Clear session** to remove the stored draft and clear the workspace. See [local draft storage](docs/architecture.md#optional-local-draft) for what happens when you close or restore a tab.

## Credits

- **PDF previews and text extraction** by Mozilla’s [PDF.js](https://mozilla.github.io/pdf.js/).
- **PDF export and ZIP packaging** use [pdf-lib](https://pdf-lib.js.org/) and [fflate](https://github.com/101arrowz/fflate).
- **Interface** built with [React](https://react.dev/) and [Lucide](https://lucide.dev/) icons, including icons derived from [Feather](https://feathericons.com/).

See [third-party credits](docs/third-party.md) for asset provenance, licenses, and build notices.

## Documentation and feedback

- [Development, testing, and deployment](docs/development.md)
- [Architecture and session data](docs/architecture.md)
- [Roadmap and feature tickets](docs/roadmap.md)
- [Report a bug or request a feature](https://github.com/ngvihoa/frondpdf/issues). For file-related issues, use a sample you can share publicly.
