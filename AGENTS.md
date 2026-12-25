# Repository Guidelines

## Project Structure & Module Organization
Core application code lives in `src/`:
- `src/app/`: Next.js App Router pages and API routes (`src/app/api/substitutions/route.ts`).
- `src/components/`: UI and layout components (`ui/`, `layout/`, legal content).
- `src/lib/`: shared utilities, analytics helpers, data processing, and date logic.
- `src/hooks/`: reusable React hooks (for example `use-substitutions.ts`).
- `src/providers/`, `src/types/`, `src/data/`, `src/test/`: providers, types, sample data, and test setup.

Configuration files are at the repo root (`next.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `.prettierrc`).

## Build, Test, and Development Commands
- `npm run dev`: start local development server with Turbopack on `http://localhost:3000`.
- `npm run prebuild`: generate Prisma client before build (runs automatically with `npm run build`).
- `npm run build`: create a production build.
- `npm run start`: run the production server from the build output.
- `npm run lint`: run ESLint (Next.js core-web-vitals + TypeScript rules).
- `npm run test`: start Vitest in watch mode.
- `npm run test:run`: run tests once (CI-friendly).
- `npm run test:coverage`: run tests with coverage reporting.

## Operational Workflows & Scripts
- `npm run prisma:generate`: generate Prisma client using `.env.local` (preferred over raw `prisma ...`); when `APP_MODE=demo`, the wrapper uses `DEMO_DATABASE_URL` as `DATABASE_URL`.
- `npm run prisma:push`: push Prisma schema to the configured database from `.env.local`; uses the same demo-aware `DEMO_DATABASE_URL` fallback behavior as `prisma:generate` when `APP_MODE=demo`.
- `npm run qstash:schedule`: (re)create the Upstash QStash dispatch schedule after first deploy or config changes (uses demo-aware `DEMO_*` fallbacks in demo mode).
- `npm run demo:scheduler:start` / `npm run demo:scheduler:stop`: start/stop the demo dispatch scheduler; `start` also sends a delayed kickoff dispatch and both commands accept `DEMO_*` env vars with base-var fallback.
- QStash scheduler defaults: production `QSTASH_CRON` defaults to `CRON_TZ=Europe/Berlin */15 6-19 * * 1-5` (the push window); demo defaults to `* * * * *` unless overridden.
- QStash auth/env requirements: provide `APP_BASE_URL`, `QSTASH_TOKEN`, and `PUSH_CRON_SECRET` (or `CRON_SECRET`) plus demo equivalents (`DEMO_*`) when running in demo mode.

## Coding Style & Naming Conventions
- Language: TypeScript (`.ts`/`.tsx`) with 2-space indentation and semicolons.
- Formatting: Prettier (`tabWidth: 2`, `trailingComma: es5`) with Tailwind plugin.
- Components: use PascalCase file names for component files (e.g. `SubstitutionCard` pattern).
- Helpers/hooks: use kebab-case files (`date-utils.ts`, `use-substitutions.ts`), and keep modules focused.
- Use `@/` imports (configured in `vitest.config.ts` and `tsconfig.json`) for `src` aliases.

## Testing Guidelines
- Framework: Vitest with `jsdom` and Testing Library setup from `src/test/setup.ts`.
- Test file patterns: `src/**/*.test.ts` and `src/**/*.test.tsx`.
- Prefer colocated tests near the module under test (examples: `src/lib/utils.test.ts`, `src/app/api/substitutions/route.test.ts`).
- Run `npm run test:run && npm run lint` before opening a PR.

## Commit & Pull Request Guidelines
- Never check out, merge into, reset, rebase, delete, force-push, or otherwise tamper with the `abgabe` branch. Treat it as a frozen submission branch.
- Follow Conventional Commit style seen in history: `feat:`, `fix:`, `test:`, optionally scoped (`fix(csp): ...`).
- Keep commits focused and descriptive; avoid generic messages.
- PRs should include:
1. A short summary of behavior changes.
2. Linked issue(s) when applicable.
3. Screenshots/GIFs for UI changes.
4. Notes about env/config changes (for example new PostHog or Untis variables).

## Security & Configuration Tips
- Keep secrets only in `.env.local`; never commit API keys or school credentials.
- Prefer the provided wrapper scripts (`npm run prisma:*`, `npm run qstash:schedule`, `npm run demo:scheduler:*`) over raw CLI commands so demo/prod env resolution stays consistent.
- When touching `src/app/api/substitutions/route.ts` or analytics code, preserve existing validation and CSP-related protections.

## Cursor Cloud specific instructions

- PostgreSQL 16 is installed in the image. The environment start script brings the cluster up, creates role `fds` and database `fds` when missing, writes a gitignored `.env.local` when that file is missing, runs `node --env-file=.env.local scripts/prisma-with-env.mjs db push --accept-data-loss --skip-generate`, then leaves `npm run dev` on port 3000.
- Generated local credentials match the README database URL (`postgresql://fds:fds-password@127.0.0.1:5432/fds?schema=public`). `ADMIN_EMAILS` is `bootstrap-admin@example.com`; the first account must use that address. `BCRYPT_ROUNDS=10` stays inside the app's allowed 10–14 range.
- Public plan is `/`. Authenticated hello-world is `/stundenplan/register`, then add one teacher on `/stundenplan/admin-setup`.
- Untis defaults to `friedrich-dessauer-schule-limburg` (`https://*.webuntis.com`). QStash and PostHog are optional and stay unset for local dev.
- Install is `npm ci` plus `npx prisma generate`. Do not commit `.env.local`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
