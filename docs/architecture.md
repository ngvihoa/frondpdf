# Architecture and session data

## Browser processing

FrondPDF is a static React app. [PDF.js](https://mozilla.github.io/pdf.js/) renders previews to canvas without running embedded PDF actions or creating an interactive link layer. [pdf-lib](https://pdf-lib.js.org/) assembles the output in a separate Web Worker, and [fflate](https://github.com/101arrowz/fflate) packages multiple PDFs into a ZIP. Workers and decoder resources are bundled with the app.

The app keeps an ordered list of page references, including the source file, page index, and rotation. Undo retains up to 40 snapshots of that list. Export copies PDF pages into a new document or embeds images as new pages. Existing document-level features, such as bookmarks, forms, and digital signatures, can be lost or changed in the new file.

## Session data

The app reads only files the user chooses and holds them in tab or worker memory for preview and export. It uses no browser storage, telemetry, upload API, or third-party CDN for document processing. The production [Content Security Policy](../vercel.json) includes `connect-src 'none'`.

Reloading, closing the tab, or clearing the session discards working data. A download creates a copy on the device. Browser extensions and syncing of the user's download directory are governed by the user's device and browser settings.

The workspace accepts unencrypted PDFs and JPG/PNG images. It limits source files to 60 MB per file and 150 MB per session, caps the page list at 600, and accepts images of up to 32 megapixels. ZIP range exports accept up to 50 groups and 600 output pages across those groups, including repeated pages. These limits help manage browser memory.

## Ideas under consideration

Page-to-image export, page numbering, watermarks, scan compression, and Vietnamese OCR are candidates for future versions. Permanent redaction, form filling, encrypted PDFs, and digital signatures require separate compatibility and integrity checks.
