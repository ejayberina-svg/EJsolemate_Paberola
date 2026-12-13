import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SOLEMATE by PABEROLA',
  description: 'SOLEMATE by PABEROLA — Every Step. Every Style.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
