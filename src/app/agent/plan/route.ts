import { NextRequest } from 'next/server';
import { isDemoMode } from '@/lib/demo-config';
import { parseDashboardScope } from '@/lib/dashboard-scope';
import {
  loadDashboardSnapshot,
  firstParam,
} from '@/lib/server/dashboard-snapshot';
import { renderDashboardMarkdown } from '@/lib/agent-content';
import {
  getOptionalSignedInUser,
  redirectIfBootstrapAdminRegistrationRequired,
  redirectIfAdminSetupRequired,
  redirectIfOnboardingIncomplete,
} from '@/lib/stundenplan-page-guards';

export async function GET(request: NextRequest) {
  const demoMode = isDemoMode();
  const user = await getOptionalSignedInUser();
  if (!user && !demoMode) await redirectIfBootstrapAdminRegistrationRequired();
  if (user) {
    await redirectIfAdminSetupRequired(user);
    redirectIfOnboardingIncomplete(user);
  }
  const params = Object.fromEntries(
    [...request.nextUrl.searchParams.keys()].map((key) => [
      key,
      request.nextUrl.searchParams.getAll(key),
    ])
  );
  const scope = user ? parseDashboardScope(firstParam(params.scope)) : 'all';
  const snapshot = await loadDashboardSnapshot({
    user,
    scope,
    params,
    headers: request.headers,
    demoMode,
  });
  const status = snapshot.timetableError ? 503 : snapshot.substitutions.status;
  return new Response(
    renderDashboardMarkdown(snapshot, scope, firstParam(params.search) ?? ''),
    {
      status,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        Vary: 'Accept, Cookie',
        'Cache-Control': 'private, no-store',
        Link: '</llms.txt>; rel="describedby"',
        ...(snapshot.substitutions.retryAfter
          ? { 'Retry-After': snapshot.substitutions.retryAfter }
          : {}),
        ...(snapshot.substitutions.isStale
          ? { 'X-Data-Source': 'stale-cache' }
          : {}),
      },
    }
  );
}
