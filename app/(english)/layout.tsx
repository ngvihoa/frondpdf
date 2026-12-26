import type { ReactNode } from 'react';
import '../../src/styles.css';

export const viewport = { themeColor: '#f8f8fc' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
