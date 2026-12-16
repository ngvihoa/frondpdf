# Development and deployment

## Run locally

Use Node.js 24 and a current desktop browser.

```sh
npm ci
npm run dev
```

Build and serve the production output locally with the same security headers configured for Vercel.

```sh
npm run build
npm run preview
```

## Run the browser tests

```sh
npx playwright install chromium
npm test
```

Set `PDF_TOOL_BROWSER_CHANNEL` to `chrome` or `msedge` to use an installed browser. The test server builds the app before running tests.

The tests cover static tool pages, offline navigation and import/export, PDF and image output, page order and rotation, selected pages and ZIP groups, session clearing, and mobile layouts.

## Deploy to Vercel

The [public repository](https://github.com/ngvihoa/frondpdf) is linked to the `frondpdf` project in the `ngvihoas-projects` Vercel workspace. Pushes to `main` trigger production builds. The production URL is [frondpdf.vercel.app](https://frondpdf.vercel.app).

To deploy your own instance, import the repository with the root directory set to the folder containing [`package.json`](../package.json). The [Vercel configuration](../vercel.json) uses the **Other** framework preset, runs the Next.js build with `npm run build`, and serves the static export from `out/`. Select Node.js 24 in Project Settings if required. You can also run `npx vercel --prod` from a directory linked to your Vercel project. The app needs no environment variables, storage services, or Vercel Functions.

To verify a deployment, open it in a fresh tab and let it finish loading. Disconnect from the network, import a sample PDF and image, reorder pages, and download the result. Open the exported PDF to verify the page order.

## Localized pages and search metadata

Next.js App Router generates static HTML for each tool and language. English pages use `/`, `/split-pdf/`, `/images-to-pdf/`, `/pdf-to-text/`, and `/pdf-to-images/`. Vietnamese pages use the same paths under `/vi/`. `/organize-pdf/` also opens the organizer and points to `/` as its canonical URL.

The tool links open the corresponding static pages directly. Once the app loads, those links use the browser History API to switch tools or languages without a fetch or a full reload. This keeps the workspace in memory and lets navigation work offline under the production content security policy.

Localized metadata lives in [`src/seo.ts`](../src/seo.ts), with titles, canonical URLs, reciprocal `hreflang` links and structured data supplied by the [tool page](../app/tool-page.tsx). The app also generates `robots.txt` and `sitemap.xml`. When changing the production hostname, update the origin in `src/seo.ts`.

The [browser asset build](../build/browser-assets.mjs) bundles PDF workers, WASM, fonts, and CMaps into application chunks for offline processing. The [export finalizer](../build/finalize-export.mjs) moves executable Next.js bootstrap scripts to local files so the static HTML runs with the existing content security policy. It also publishes the dependency license notices.
