import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { applicationSchema, serializeJsonLd } from '@/lib/agent-content';
import { loadDashboardSnapshot } from '@/lib/server/dashboard-snapshot';
import { LandingHeader } from '@/components/layout/landing-header';
import { DashboardClient } from '@/components/stundenplan/dashboard-client';
import {
  DASHBOARD_SCOPE_PARAM,
  parseDashboardScope,
} from '@/lib/dashboard-scope';
import { isDemoMode } from '@/lib/demo-config';
import {
  getOptionalSignedInUser,
  redirectIfBootstrapAdminRegistrationRequired,
  redirectIfAdminSetupRequired,
  redirectIfOnboardingIncomplete,
} from '@/lib/stundenplan-page-guards';

export const metadata: Metadata = {
  title: 'FDS Vertretungsplan – Friedrich-Dessauer-Schule Limburg',
  description:
    'Aktuelle Vertretungen der Friedrich-Dessauer-Schule Limburg: Wähle einen Tag und finde Änderungen für deine Klasse, dein Fach, deinen Raum oder deine Lehrkraft.',
  openGraph: {
    type: 'website',
    locale: 'de_DE',
    url: 'https://fds.devbrew.dev/',
    siteName: 'FDS Vertretungsplan',
    title: 'FDS Vertretungsplan – Friedrich-Dessauer-Schule Limburg',
    description:
      'Aktuelle Vertretungen und Unterrichtsänderungen der Friedrich-Dessauer-Schule Limburg.',
    images: [
      {
        url: 'https://fds.devbrew.dev/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'FDS Vertretungsplan – Friedrich-Dessauer-Schule Limburg',
      },
    ],
  },
  twitter: { card: 'summary_large_image' },
  other: { 'is-agentic-site-type': 'app' },
  alternates: {
    canonical: 'https://fds.devbrew.dev/',
  },
  robots: {
    index: true,
    follow: true,
  },
};

interface HomePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const demoMode = isDemoMode();
  const user = await getOptionalSignedInUser();
  const resolvedSearchParams = (await searchParams) ?? {};

  if (!user) {
    if (!demoMode) {
      await redirectIfBootstrapAdminRegistrationRequired();
    }

    const initialSnapshot = await loadDashboardSnapshot({
      user: null,
      scope: 'all',
      params: resolvedSearchParams,
      headers: await headers(),
      demoMode,
    });
    return (
      <div className="bg-[rgb(var(--color-background))]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(applicationSchema),
          }}
        />
        <LandingHeader />
        <main
          id="main-content"
          className="mx-auto w-full max-w-7xl px-4 py-8 md:px-6"
        >
          <DashboardClient
            initialScope="all"
            isAuthenticated={false}
            isDemoMode={demoMode}
            initialSnapshot={initialSnapshot}
          />
        </main>
      </div>
    );
  }

  await redirectIfAdminSetupRequired(user);
  redirectIfOnboardingIncomplete(user);

  const scopeCandidate = Array.isArray(
    resolvedSearchParams[DASHBOARD_SCOPE_PARAM]
  )
    ? resolvedSearchParams[DASHBOARD_SCOPE_PARAM][0]
    : resolvedSearchParams[DASHBOARD_SCOPE_PARAM];
  const scope = parseDashboardScope(scopeCandidate);
  const initialSnapshot = await loadDashboardSnapshot({
    user,
    scope,
    params: resolvedSearchParams,
    headers: await headers(),
    demoMode,
  });

  return (
    <div className="bg-[rgb(var(--color-background))]">
      <LandingHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl px-4 py-8 md:px-6"
      >
        <DashboardClient
          initialScope={scope}
          isAuthenticated
          isDemoMode={demoMode}
          initialSnapshot={initialSnapshot}
        />
      </main>
    </div>
  );
}
