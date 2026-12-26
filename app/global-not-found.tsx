import type { Metadata } from 'next';
import { favicon } from './tool-page';
import '../src/styles.css';

export const viewport = { themeColor: '#f8f8fc' };

export const metadata: Metadata = {
  title: 'Page not found | FrondPDF',
  icons: { icon: favicon },
};

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="not-found">
          <h1>Page not found</h1>
          <p>This page does not exist on FrondPDF.</p>
          <p className="not-found-links">
            <a className="button primary" href="/">Open FrondPDF</a>
            <a className="button secondary" href="/vi/" lang="vi" hrefLang="vi">Tiếng Việt</a>
          </p>
        </main>
      </body>
    </html>
  );
}
