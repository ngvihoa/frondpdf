# Architecture and session data

## Browser processing

FrondPDF is a static React app. [PDF.js](https://mozilla.github.io/pdf.js/) renders previews to canvas without running embedded PDF actions or creating an interactive link layer. [pdf-lib](https://pdf-lib.js.org/) assembles the output in a separate Web Worker, and [fflate](https://github.com/101arrowz/fflate) packages multiple PDFs into a ZIP. Workers and decoder resources are bundled with the app.

The app keeps an ordered list of page references, including the source file, page index, and rotation. Undo retains up to 40 snapshots of that list. Export copies PDF pages into a new document or embeds images as new pages. Existing document-level features, such as bookmarks, forms, and digital signatures, can be lost or changed in the new file.

## Exporting image pages

Image previews and export share the same [layout calculation](../src/image-layout.ts). Image pages can match the source proportions or use A4, A3, Letter, Legal, or custom dimensions in millimeters. Fixed sizes support portrait or landscape, margins, and fit or fill. Fill crops the pixels outside the visible area before embedding. These settings leave copied PDF pages at their original size.

The full-resolution preset retains available source pixels within the chosen crop. The 200 and 150 DPI presets cap the raster resolution at the actual placed size for fixed paper. When matching the image size, they cap the long edge to the equivalent A4 long edge at the chosen DPI. The worker never enlarges the source raster. JPEGs are re-encoded, and opaque PNGs can become JPEGs in compressed presets. PNGs with visible transparency stay PNG. Download feedback reflects measured output bytes, and actual savings depend on the source and settings.

## Compressing source PDFs

Compression runs in the export worker on the selected original PDF. The three presets cap the long edge of an eligible image at 2,800, 2,000, or 1,400 pixels and progressively lower JPEG quality. The worker replaces smaller embedded images at their existing object references, preserving page boxes, rotation, and page content streams, including selectable text and vector drawing commands.

The first version handles opaque 8-bit RGB and grayscale image streams encoded as JPEG or plain Flate, up to 16 million pixels and 8,192 pixels on either axis. It leaves inline images, images with masks, and unsupported encodings unchanged. PDFs with signature fields are ineligible. Downloads are available only when the resulting PDF is smaller than the original.

## Signing source PDFs

The signing panel signs every page of the selected PDF. To sign workspace edits, export those edits first, then add that PDF as a source. FrondPDF creates an invisible PDF signature field and embeds a detached SHA-256/RSA CMS signature (`adbe.pkcs7.detached`). The signature covers the complete output except the signature value itself. PDF readers check document integrity and evaluate the attached certificate against their own trust settings.

The signer accepts PKCS#12 files (`.p12` or `.pfx`) up to 1 MB containing a matching RSA certificate and private key. The source PDF limit is 20 MB. It uses the device clock for the signing time. Trusted timestamps, hardware tokens, and long-term validation data are outside this signing flow.

A dedicated worker receives the certificate bundle and passphrase for one signing operation and terminates afterward. The certificate bundle, passphrase, and private key stay out of draft storage. The signed copy is a download. The app refuses PDFs containing signature fields or certification entries because signing rewrites the document. It also refuses XFA forms.

## Permanently redacting source PDFs

The editor lets users mark and preview regions on each page. Export renders every page at 144 DPI, overwrites the marked pixels on the canvas, and builds a new PDF using only the resulting page images. The export discards searchable text (including hidden OCR), source images, hidden layers, annotations, links, and document metadata. The input file is preserved. To redact workspace edits, export them first and open that PDF as a source. Review every page for repeated or unmarked sensitive content before sharing the copy.

Redaction accepts readable PDF sources up to 30 MB and 50 pages. Signed or certified documents and interactive forms are rejected. Parsing or rendering failures and outputs that exceed the raster limits stop the download. Closing the editor clears its markings. The [synthetic fixture](../tests/fixtures/redaction-synthetic.pdf) contains selectable text, a scanned image, hidden OCR, an optional layer, and an attachment for regression testing.

## Session data

The app reads only files the user chooses and holds them in tab or worker memory for preview and export. By default, it does not write documents or workspace data to browser storage. It uses no telemetry, upload API, or third-party CDN for document processing. The production [Content Security Policy](../vercel.json) includes `connect-src 'none'`.

Reloading or closing the tab discards the in-memory workspace by default. A download creates a copy on the device. Browser extensions and syncing of the user's download directory are governed by the user's device and browser settings.

The PDF workspace accepts PDFs and still JPG, PNG, WebP, and AVIF images. Organize, Split, PDF to text, and PDF to images use that workspace to let users export the same document in different formats. Images to PDF has its own page list, edit history, and export name. Switching tools keeps both workspaces in memory in the current tab.

The app limits source files to 60 MB per file and 150 MB per session, caps each page list at 600, and accepts images of up to 32 megapixels. ZIP range exports accept up to 50 groups and 600 output pages across those groups, including repeated pages. These limits help manage browser memory.

## Opening encrypted PDFs

FrondPDF accepts known passwords for standard PDF encryption (RC4, AES-128, and AES-256). QPDF runs in a dedicated browser worker with bundled WebAssembly. The app limits encrypted inputs to 30 MB to keep worker memory manageable. It terminates the worker after each password attempt. Certificate-based encryption is unsupported.

The worker inspects PDF permissions before creating a decrypted working copy. If the document restricts editing, extraction, accessibility, or printing, FrondPDF requires the owner password because its workspace supports those operations. Other encrypted PDFs accept the open password. The decrypted working copy and its page history are excluded from local drafts. Downloads from unlocked sources are saved without password protection.

## Optional local draft

**Settings → Keep documents when reloading** is off by default. When enabled, the app stores the source documents, page order, edit history, and export settings in IndexedDB. Files and workspace metadata are encrypted with AES-GCM. The tab's key and draft ID are stored in `sessionStorage` so a regular reload can open the draft again. The app uses a Web Lock to keep another live tab from opening a draft even if the browser copied that tab's session storage.

Wait for **Local draft saved** before reloading. Turning the setting off deletes the saved copy and retains the in-memory workspace. **Clear session** deletes both and turns off draft storage. Saved files and edits are local to this browser. Original and downloaded files are unaffected.

Closing a tab usually discards its key, although browser session restoration can restore it. Closing cannot guarantee immediate deletion of the encrypted draft. Drafts expire 24 hours after the last successful save. On a later visit, FrondPDF removes expired drafts when the browser supports database enumeration and another live tab does not hold the draft lock. Browser storage controls can also remove the site's local data.

## Roadmap

See the [roadmap and feature tickets](roadmap.md) for the proposed implementation order and acceptance criteria.
