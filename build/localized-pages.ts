import type { Plugin } from 'vite';
import { copy, localeFromPath, localePaths } from '../src/locale.ts';
import { languageAlternates, origin, seoFor } from '../src/seo.ts';

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function localizedPages(): Plugin {
  return {
    name: 'localized-pages',
    transformIndexHtml(html, { path }) {
      const locale = localeFromPath(path);
      const text = copy[locale];
      const [, , heading, lead] = text.tools.workspace;
      const { title, url, image, meta, schema } = seoFor(locale);
      const metadata = [
        `<title>${escapeHtml(title)}</title>`,
        `<link rel="canonical" href="${url}" />`,
        ...languageAlternates.map(([lang, href]) => `<link rel="alternate" hreflang="${lang}" href="${href}" />`),
        ...meta.map(([attribute, content]) => `<meta ${attribute} content="${escapeHtml(content)}" />`),
        '<meta name="robots" content="index, follow, max-image-preview:large" />',
        '<meta property="og:type" content="website" />',
        '<meta property="og:site_name" content="FrondPDF" />',
        `<meta property="og:image" content="${image}" />`,
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        '<meta property="og:image:alt" content="FrondPDF" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        `<meta name="twitter:image" content="${image}" />`,
        '<meta name="twitter:image:alt" content="FrondPDF" />',
        `<script type="application/ld+json" id="app-schema">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>`,
      ].join('\n    ');
      const initialContent = `<main class="initial-content">
  <h1>${escapeHtml(heading)}</h1>
  <p>${escapeHtml(lead)}</p>
  <nav aria-label="${escapeHtml(text.language)}"><a href="${localePaths.en}" lang="en" hreflang="en">English</a> · <a href="${localePaths.vi}" lang="vi" hreflang="vi">Tiếng Việt</a></nav>
  <noscript><p>${locale === 'en' ? 'Enable JavaScript to work with your files.' : 'Bật JavaScript để thao tác với tệp của bạn.'}</p></noscript>
</main>`;
      return html.replace('<!-- page-metadata -->', metadata).replace('<!-- initial-content -->', initialContent);
    },
    generateBundle() {
      const urls = Object.values(localePaths).map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`,
      });
    },
  };
}
