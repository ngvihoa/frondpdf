# Third-party credits

## Application libraries

| Project | Use in FrondPDF | License |
| --- | --- | --- |
| [Mozilla PDF.js](https://github.com/mozilla/pdf.js) | PDF parsing and preview rendering | Apache-2.0 |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | PDF page copying, image embedding, and export | MIT |
| [fflate](https://github.com/101arrowz/fflate) | ZIP export | MIT |
| [dnd kit](https://github.com/clauderic/dnd-kit) | Animated page reordering with pointer and keyboard controls | MIT |
| [qpdf](https://github.com/qpdf/qpdf) via [qpdf-wasm](https://github.com/arshad-shah/qpdf-wasm) | Opening PDFs with a known password in a browser worker | Apache-2.0, MIT for the wrapper |
| [SignPDF](https://github.com/vbuch/node-signpdf) and [Forge](https://github.com/digitalbazaar/forge) | PDF signature fields, PKCS#12 parsing, and detached CMS signing | MIT for SignPDF, BSD-3-Clause or GPL-2.0 for Forge |
| [Buffer](https://github.com/feross/buffer) | Browser Buffer API for the PDF signer | MIT |
| [React and React DOM](https://github.com/react/react) | User interface | MIT |
| [Next.js](https://nextjs.org/) | Static tool pages, routing, and page metadata | MIT |
| [Lucide](https://github.com/lucide-icons/lucide) | Interface icons | ISC, with MIT for icons derived from [Feather](https://github.com/feathericons/feather) by Cole Bemis and contributors |

## Visual and PDF assets

- The [FrondPDF favicon](../public/favicon.svg) and [link preview card](../public/social-card.png) are project-local assets. The app's document illustration is composed with CSS and Lucide icons.
- The interface uses installed system fonts. The fonts and CMaps bundled by PDF.js are used for rendering documents. The font credits include the PDFium/Foxit font assets and Liberation Sans. The PDF.js decoder assets also include JBIG2 and OpenJPEG components.

## Development tools

[esbuild](https://esbuild.github.io/) (MIT) bundles browser workers, [TypeScript](https://www.typescriptlang.org/) (Apache-2.0) checks types, and [Playwright](https://playwright.dev/) (Apache-2.0) runs browser tests. [Vercel](https://vercel.com/) hosts the production site.

## Distributed notices

The production build publishes [application bundle notices](https://frondpdf.vercel.app/third-party-licenses.md) and [PDF asset and worker notices](https://frondpdf.vercel.app/pdf-asset-licenses.txt). The latter includes the upstream CMap, font, and decoder notices from `pdfjs-dist`, plus notices for pdf-lib, fflate, qpdf-wasm, the signing libraries, and their bundled worker dependencies.
