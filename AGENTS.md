# FDS Vertretungsplan

The public substitution plan for Friedrich-Dessauer-Schule Limburg lives at `/`.
Personal timetables, admin setup and notification settings live under `/stundenplan`.

## Code map

- Next.js App Router pages and API routes live in `src/app/`. Middleware in `src/middleware.ts` sets CSP and allows guests to reach login, registration and the dashboard's public view.
- NextAuth uses credentials, bcrypt and JWT sessions in `src/lib/auth.ts`. Use `requireUser()` or `requireAdmin()` from `src/lib/auth/guards.ts` for protected APIs. The PostgreSQL schema lives in `prisma/schema.prisma`.
- `/api/substitutions?date=YYYYMMDD` delegates to `src/lib/server/substitution-response.ts` for validation, per-instance rate limiting (60 requests per minute per IP) and caching (30 seconds, up to 30 minutes on error). WebUntis retries use exponential backoff in `src/lib/untis-client.ts`.
- The dashboard loads its initial snapshot per request. Keep personal scope checks on the server and personal data out of shared caches. Same-scope day changes use browser history.
- QStash calls `/api/internal/push/dispatch`, which compares substitution fingerprints with `NotificationState` to avoid duplicate Web Push alerts. `public/sw.js` handles push events and notification clicks.

## Project rules

- Never check out, merge into, reset, rebase, delete, force-push, or otherwise tamper with `abgabe`. It is the frozen submission branch.
- Keep local secrets only in `.env.local`. Never commit API keys or school credentials.
- Preserve substitution request validation and CSP protections when changing the WebUntis proxy or analytics.
- Use `@/` for `src/` imports, PascalCase for new component files and kebab-case for helpers and hooks. Follow the repository's Prettier config.
- Use strict TypeScript and Tailwind CSS 4. Prefer Server Components and add `use client` where interactivity requires it.

## Local setup and verification

- Use Node.js 22.22.2+ on 22.x, 24.15+ on 24.x, or 26+. After checkout run `npm ci`, configure `.env.local` and run `npm run prisma:generate` before local development, tests or type checks. Prisma 7 generates into `src/generated/prisma`. For an offline type check without a database URL, use `npm run prebuild` followed by `npx tsc --noEmit`.
- With a configured database, run `npm run dev` (default `http://localhost:3000`). When no admin exists, only the first address in `ADMIN_EMAILS` can register at `/stundenplan/register`. Add a teacher at `/stundenplan/admin-setup` if the directory is empty.
- Colocate tests under `src/`. Vitest runs `.test.ts` in Node and `.test.tsx` in jsdom. For a TypeScript test without JSX that needs the DOM, add `// @vitest-environment jsdom` at the top.
- Use `npm run test` for watch mode, `npm run test:coverage` for coverage and `npm run build` for a production build.
- Run `npm run test:run && npm run lint` before opening a PR. Use focused Conventional Commits. Include a behavior summary, relevant issues, screenshots or GIFs for UI changes, and any environment or configuration changes in the PR.
- Vercel skips builds only for a nonempty diff against the previous successful deployment limited to root Markdown and `.md`, `.rst`, `.pdf` or `.mmd` under `docs/`. Missing or unsafe history triggers a build. Run `sh scripts/vercel-ignore-build.test.sh` to check the rule.

## Database and push notifications

- Prefer `npm run prisma:generate` and `npm run prisma:push`. Both load `.env.local`. With `APP_MODE=demo`, an unset or blank `DEMO_DATABASE_URL` falls back to `DATABASE_URL`. Verify the target before pushing a schema. The build's prebuild step calls Prisma directly.
- Delta dispatch reads state once for eligible users and ready dates, then processes up to eight users concurrently with ordered days per user. A valid later date for today suppresses dispatch. Stop before any weekday gap, include today on the first day back, and skip imports without changing their state. A valid empty plan clears its prior state. Upstream failures return 503 before writes or sends. Verify dispatch changes against a scheduled run in runtime logs.
- `npm run qstash:schedule` loads `.env.local` and matches the existing schedule by label. Check `APP_MODE`, `APP_BASE_URL`, demo overrides and the current schedule first. No matching label creates a new schedule and can leave a second one running. Production defaults to every 15 minutes on weekdays from 06:00 through 19:45 in `APP_TIMEZONE` (default Europe/Berlin). Demo defaults to every minute.
- Verify the QStash account, destination and label before changing schedules. `npm run demo:scheduler:start` and `npm run demo:scheduler:stop` prefer `DEMO_*` settings but fall back to base settings regardless of `APP_MODE`. Start also queues a dispatch after 10 seconds. Stop deletes the matching schedule.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
