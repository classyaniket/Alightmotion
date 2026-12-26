import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Kine · Phone motion editor',
  description:
    'Kine is a free, phone-first motion graphics editor. Add clips, text and effects, set keyframes, and render 1080x1920 video on your phone. Claude can build edits over MCP.',
  applicationName: 'Kine',
  appleWebApp: { capable: true, title: 'Kine', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#07080d',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
