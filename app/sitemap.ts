import { locales, modes, toolPath } from '../src/routes';
import { origin } from '../src/seo';

export const dynamic = 'force-static';

export default function sitemap() {
  return locales.flatMap((locale) => modes.map((mode) => ({ url: origin + toolPath(locale, mode) })));
}
