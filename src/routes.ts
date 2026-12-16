import { copy, localeFromPath, localePaths, type Locale } from './locale';

export const toolSlugs = {
  workspace: 'organize-pdf',
  extract: 'split-pdf',
  images: 'images-to-pdf',
  text: 'pdf-to-text',
  pageImages: 'pdf-to-images',
} as const;

export type Mode = keyof typeof toolSlugs;
export const modes = Object.keys(toolSlugs) as Mode[];
export const locales = Object.keys(localePaths) as Locale[];

export function toolPath(locale: Locale, mode: Mode) {
  return mode === 'workspace' ? localePaths[locale] : `${localePaths[locale]}${toolSlugs[mode]}/`;
}

export function routeFromPath(path: string) {
  const locale = localeFromPath(path);
  const slug = path.replace(/^\/vi(?=\/|$)/, '').split('/').filter(Boolean)[0];
  const mode = modes.find((id) => toolSlugs[id] === slug) ?? 'workspace';
  return { locale, mode };
}

export function toolMetadata(locale: Locale, mode: Mode) {
  return copy[locale].tools[mode];
}
