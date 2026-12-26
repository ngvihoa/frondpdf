import type { Locale } from './locale';
import { toolMetadata, toolPath, type Mode } from './routes';

export const origin = 'https://frondpdf.vercel.app';

const metadata = {
  en: {
    title: 'Merge, Split & Organize PDFs Online | FrondPDF',
    description: 'Merge, split, and reorder PDFs or convert JPG, PNG, WebP, and AVIF to PDF for free. FrondPDF processes files in your browser without uploads.',
    socialLocale: 'en_US',
  },
  vi: {
    title: 'Gộp, tách và sắp xếp PDF online | FrondPDF',
    description: 'Gộp, tách, đổi thứ tự trang PDF hoặc chuyển JPG, PNG, WebP và AVIF thành PDF miễn phí. FrondPDF xử lý tệp ngay trên trình duyệt.',
    socialLocale: 'vi_VN',
  },
};

export function seoFor(locale: Locale, mode: Mode) {
  const profile = metadata[locale];
  const [, , heading, lead] = toolMetadata(locale, mode);
  const title = mode === 'workspace' ? profile.title : `${heading} | FrondPDF`;
  const description = mode === 'workspace' ? profile.description : lead;
  const { socialLocale } = profile;
  const alternateSocialLocale = metadata[locale === 'en' ? 'vi' : 'en'].socialLocale;
  const url = origin + toolPath(locale, mode);
  const alternates = { en: origin + toolPath('en', mode), vi: origin + toolPath('vi', mode), 'x-default': origin + toolPath('en', mode) };
  const image = origin + '/social-card.png';
  const meta = [
    ['name="description"', description],
    ['property="og:title"', title],
    ['property="og:description"', description],
    ['property="og:url"', url],
    ['property="og:locale"', socialLocale],
    ['property="og:locale:alternate"', alternateSocialLocale],
    ['name="twitter:title"', title],
    ['name="twitter:description"', description],
  ] as const;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'FrondPDF',
    url,
    description,
    image,
    inLanguage: locale,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires a modern browser with JavaScript enabled.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
  };
  return { title, description, url, alternates, image, socialLocale, alternateSocialLocale, meta, schema };
}
