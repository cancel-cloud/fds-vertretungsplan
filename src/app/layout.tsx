import type { Metadata } from 'next';
import { Suspense } from 'react';
import './globals.css';
import { AppErrorBoundary } from '@/components/error-boundary';
import { ThemeProvider } from '@/providers/theme-provider';
import { PostHogProvider } from '@/providers/posthog-provider';
import { GlobalCommandMenu } from '@/components/command/global-command-menu';
import { isDemoMode } from '@/lib/demo-config';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { SiteFooter } from '@/components/layout/site-footer';

export const metadata: Metadata = {
  metadataBase: new URL('https://fds.devbrew.dev'),
  title: 'FDS Vertretungsplan – Friedrich-Dessauer-Schule Limburg',
  description:
    'Aktuelle Vertretungen der Friedrich-Dessauer-Schule Limburg: Wähle einen Tag und finde Änderungen für deine Klasse, dein Fach, deinen Raum oder deine Lehrkraft.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'FDS Vertretungsplan',
  },
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const demoMode = isDemoMode();

  return (
    <html lang="de" suppressHydrationWarning>
      <body className="antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-foreground"
        >
          Zum Inhalt springen
        </a>
        <AppErrorBoundary>
          <ThemeProvider>
            <PostHogProvider>
              <div className="flex min-h-screen flex-col">
                <div className="flex flex-1 flex-col">{children}</div>
                <SiteFooter />
              </div>
              <Suspense fallback={null}>
                <GlobalCommandMenu isDemoMode={demoMode} />
              </Suspense>
              <Analytics />
              <SpeedInsights />
            </PostHogProvider>
          </ThemeProvider>
        </AppErrorBoundary>
      </body>
    </html>
  );
}
