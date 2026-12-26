import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../src/App';
import type { Locale } from '../src/locale';
import { modes, toolSlugs, type Mode } from '../src/routes';
import { seoFor } from '../src/seo';

export type ToolParams = { tool?: string[] };
export const favicon = `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), 'public/favicon.svg'), 'base64')}`;

export function staticToolParams() {
  return [{ tool: [] }, ...modes.map((mode) => ({ tool: [toolSlugs[mode]] }))];
}

function getMode(tool: ToolParams['tool']): Mode {
  if (!tool?.length) return 'workspace';
  const mode = modes.find((item) => toolSlugs[item] === tool[0]);
  if (!mode || tool.length !== 1) notFound();
  return mode;
}

export function toolMetadataFor(locale: Locale, params: ToolParams): Metadata {
  const seo = seoFor(locale, getMode(params.tool));
  const image = { url: seo.image, width: 1200, height: 630, alt: 'FrondPDF' };
  return {
    title: seo.title,
    description: seo.description,
    alternates: { canonical: seo.url, languages: seo.alternates },
    icons: { icon: favicon },
    robots: { index: true, follow: true, 'max-image-preview': 'large' },
    openGraph: {
      type: 'website', siteName: 'FrondPDF', title: seo.title, description: seo.description,
      url: seo.url, locale: seo.socialLocale, alternateLocale: seo.alternateSocialLocale, images: [image],
    },
    twitter: { card: 'summary_large_image', title: seo.title, description: seo.description, images: [image] },
  };
}

export function ToolPage({ locale, params }: { locale: Locale; params: ToolParams }) {
  const mode = getMode(params.tool);
  const { schema } = seoFor(locale, mode);
  return <>
    <script id="app-schema" type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replaceAll('<', '\\u003c') }} />
    <App initialLocale={locale} initialMode={mode} />
    <noscript><p>{locale === 'vi' ? 'Bật JavaScript để thao tác với tệp.' : 'Enable JavaScript to work with your files.'}</p></noscript>
  </>;
}
