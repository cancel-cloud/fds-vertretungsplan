# Agent Readiness Implementation Plan

**Goal:** Make real substitution data accessible to agents without altering scope or access rules.

**Architecture:** Share the existing substitution response service across API, initial HTML and Markdown. Populate the existing dashboard and hook from a serialized request-specific snapshot; perform authenticated timetable matching only for the authenticated user. Negotiate Markdown through a homepage rewrite and fallback 404 handler.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Prisma, Vitest.

1. Write failing tests for Accept negotiation and server dashboard snapshots. Extract `src/lib/server/substitution-response.ts` from the API route without changing behavior. Add server loader and shared serialized types; test guest queries, personal filtering inputs, dates, failures and stale headers.
2. Write failing hook/SSR tests. Populate `src/app/page.tsx`, `src/components/stundenplan/dashboard-client.tsx` and `src/hooks/use-substitutions.ts` from snapshots, preserving URL navigation, push targets and personal filters. Display data provenance.
3. Write failing Markdown route/middleware tests. Add `src/lib/agent-content.ts`, homepage Markdown handler, fallback Markdown 404 handler and static `public/llms.txt`; verify content type, status, cache headers, escaped content and Accept preferences.
4. Extend metadata and semantic rendering tests. Add SoftwareApplication JSON-LD and OG metadata/image. Correct menu, calendar and promo heading levels. Keep canonical, noindex policy and German legal pages.
5. Run all Vitest tests, ESLint, TypeScript and production build. Verify actual local HTML/Markdown responses and 404 plus machine files. Record verified outcomes and limitations in `docs/agent-readiness.md`.

Execute in this chat as authorized by the user, without delegation. Leave implementation changes reviewable and uncommitted.
