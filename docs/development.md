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

The tests cover offline import and export, PDF and image output, page order and rotation, selected pages and ZIP groups, session clearing, and A4 export at a mobile viewport width.

## Deploy to Vercel

The [public repository](https://github.com/ngvihoa/frondpdf) is linked to the `frondpdf` project in the `ngvihoas-projects` Vercel workspace. Pushes to `main` trigger production builds. The production URL is [frondpdf.vercel.app](https://frondpdf.vercel.app).

To deploy your own instance, import the repository with the root directory set to the folder containing [`package.json`](../package.json). The [Vercel configuration](../vercel.json) selects Vite, runs `npm run build`, and serves `dist/`. Select Node.js 24 in Project Settings if required. You can also run `npx vercel --prod` from a directory linked to your Vercel project. The app needs no environment variables, storage services, or Vercel Functions.

To verify a deployment, open it in a fresh tab and let it finish loading. Disconnect from the network, import a sample PDF and image, reorder pages, and download the result. Open the exported PDF to verify the page order.

## Localized pages and search metadata

The Vite build produces English HTML at `/` and Vietnamese HTML at `/vi/`. The locale URL determines the initial language. Switching in the app updates the URL and metadata while keeping the active workspace in memory.

Localized titles, descriptions, canonical URLs, and sharing metadata live in [`src/seo.ts`](../src/seo.ts). The [localized pages plugin](../build/localized-pages.ts) adds those tags, reciprocal `hreflang` links, WebApplication structured data, and text that can be read before the app scripts execute. It also emits `robots.txt` and `sitemap.xml`. When changing the production hostname, update the origin in `src/seo.ts` so these outputs agree.
