import { localePaths, type Locale } from './locale.ts';

export const origin = 'https://frondpdf.vercel.app';
export const languageAlternates = [
  ['en', origin + localePaths.en],
  ['vi', origin + localePaths.vi],
  ['x-default', origin + localePaths.en],
] as const;

const metadata = {
  en: {
    title: 'Merge, Split & Organize PDFs Online | FrondPDF',
    description: 'Merge, split, reorder, and rotate PDF pages or convert JPG and PNG to PDF for free. FrondPDF processes files in your browser without uploading them.',
    socialLocale: 'en_US',
  },
  vi: {
    title: 'Gộp, tách và sắp xếp PDF online | FrondPDF',
    description: 'Gộp, tách, đổi thứ tự và xoay trang PDF hoặc chuyển ảnh JPG, PNG thành PDF miễn phí. FrondPDF xử lý tệp trên trình duyệt, không tải lên máy chủ.',
    socialLocale: 'vi_VN',
  },
};

export function seoFor(locale: Locale) {
  const { title, description, socialLocale } = metadata[locale];
  const alternateSocialLocale = metadata[locale === 'en' ? 'vi' : 'en'].socialLocale;
  const url = origin + localePaths[locale];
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
  return { title, url, image, meta, schema };
}
