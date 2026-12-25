# 📚 FDS Vertretungsplan V2

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Next.js](https://img.shields.io/badge/Next.js-16.5.3-black)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0.3-3178C6)
![React](https://img.shields.io/badge/React-19.3.1-61DAFB)

Eine moderne, persönliche Vertretungsplan-App für die Friedrich-Dessauer-Schule Limburg.

V2 kombiniert:
- 🌍 **Öffentliche Vertretungsansicht** unter `/`
- 👤 **Persönlichen Bereich** unter `/stundenplan` mit Account, eigenem Stundenplan und Push-Benachrichtigungen

---

## ✨ Was ist neu in V2?

- 🔐 **User-System** mit Registrierung/Login (E-Mail + Passwort)
- 🧑‍🏫 **Admin-Bereich** mit Lehrer-Kürzel ↔ Vollname und User-Verwaltung
- 🗓️ **Persönlicher Stundenplan** (Mo–Fr, 1–16, Einzel-/Doppelstunde, gerade/ungerade Woche)
- 🎯 **Relevanz-Matching**: Nur Vertretungen, die wirklich zu deinem Stundenplan passen
- 🔔 **Web Push Notifications** (iOS/Browser via VAPID)
- 🧠 **Anti-Spam-Logik**: Push nur bei Änderungen (Delta-basiert)
- ⚙️ **User-Settings**: Vorschau-Tage `1..2` Schultage (Default `1`)
- ☁️ **Upstash QStash** Scheduler für automatischen 15-Minuten-Dispatch

---

## Verfügbare Schultage

Startseite und Dashboard öffnen den heutigen Berliner Schultag oder den nächsten Schultag laut WebUntis. Die Schnellansicht umfasst diesen Tag und zwei weitere Schultage, am Wochenende normalerweise Montag bis Mittwoch. Der Kalender bietet auch die letzten zwei verfügbaren Schultage vor Ferien oder Feiertagen an. Ein leerer Plan zählt als Schultag. [Details zur Datumsauswahl](docs/school-days.md)

## 🏗️ Tech Stack

- **Next.js 16.5.3** (App Router)
- **React 19.3.1**
- **TypeScript 6.0.3** mit **Vitest 5.1.2**
- **Prisma 7.10.1** mit PostgreSQL über `@prisma/adapter-pg`
- **NextAuth (Credentials)**
- **web-push** (VAPID)
- **Upstash QStash**

---

## 🚀 Schnellstart (Lokal)

### 1) Repository klonen + installieren

Für die Testwerkzeuge Node.js 22.22.2+ (22.x), 24.15+ (24.x) oder ab 26 verwenden.

```bash
git clone https://github.com/cancel-cloud/fds-vertretungsplan.git
cd fds-vertretungsplan
npm ci
```

### 2) `.env.local` anlegen

```env
# WebUntis
UNTIS_SCHOOL=friedrich-dessauer-schule-limburg
UNTIS_BASE_URL=https://friedrich-dessauer-schule-limburg.webuntis.com

# Auth
AUTH_SECRET=replace-with-a-long-random-secret
# Nur die erste nicht leere Adresse zählt, und nur solange kein Admin existiert.
ADMIN_EMAILS=bootstrap-admin@example.com
APP_TIMEZONE=Europe/Berlin
BCRYPT_ROUNDS=12  # Password hashing cost factor (10-14 recommended, higher = more secure but slower)

# Database
DATABASE_URL=postgresql://fds:fds-password@localhost:5432/fds?schema=public

# Push (VAPID)
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:admin@example.com
PUSH_APP_NAME=FDS Stundenplan

# Dispatch Secret
PUSH_CRON_SECRET=replace-with-a-long-random-secret
# optional fallback
CRON_SECRET=

# Upstash QStash
QSTASH_TOKEN=
QSTASH_CURRENT_SIGNING_KEY=
QSTASH_NEXT_SIGNING_KEY=
QSTASH_URL=https://qstash.upstash.io
QSTASH_CRON="CRON_TZ=Europe/Berlin */15 6-19 * * 1-5"
QSTASH_SCHEDULE_LABEL=fds-dispatch-v1
APP_BASE_URL=https://your-domain.example
QSTASH_EXPECTED_URL=

# Dev
ALLOWED_DEV_ORIGINS=
NEXT_PUBLIC_ENABLE_FOREGROUND_POLLING_NOTIFICATIONS=false

# Optional Analytics
NEXT_PUBLIC_POSTHOG_KEY=
NEXT_PUBLIC_POSTHOG_HOST=https://eu.i.posthog.com
POSTHOG_API_KEY=
POSTHOG_HOST=https://eu.i.posthog.com

```

### 3) VAPID Keys generieren

```bash
npx web-push generate-vapid-keys
```

### 4) Prisma Client generieren

Nach jedem frischen Checkout vor Entwicklung, Tests und Typprüfung ausführen. Prisma 7 erzeugt den Client beim Schema-Abgleich nicht automatisch.

```bash
npm run prisma:generate
```

Nur für eine neue oder bewusst zu aktualisierende Datenbank das Ziel in `.env.local` prüfen und anschließend das Schema übertragen. Bei leerer `DEMO_DATABASE_URL` greift auch im Demo-Modus `DATABASE_URL`.

```bash
npm run prisma:push
```

### 5) Development starten

```bash
npm run dev
```

Danach:
- 🌍 `http://localhost:3000/`
- 👤 `http://localhost:3000/stundenplan`

---

## ☁️ Upstash QStash korrekt einrichten

Wenn der automatische Dispatch laufen soll, brauchst du einen **Upstash-Account**.

### Schritt-für-Schritt

1. Account erstellen: [https://upstash.com](https://upstash.com)
2. In QStash folgende Werte kopieren und in `.env.local` setzen:
   - `QSTASH_TOKEN`
   - `QSTASH_CURRENT_SIGNING_KEY`
   - `QSTASH_NEXT_SIGNING_KEY`
3. `APP_BASE_URL` auf deine echte, von außen erreichbare URL setzen
   - Vercel: `https://dein-projekt.vercel.app`
   - Self-hosted: `https://vertretungsplan.example`
4. `PUSH_CRON_SECRET` setzen
5. Vor dem Ausführen `APP_MODE`, `APP_BASE_URL`, QStash-Konto, Label und bestehenden Zeitplan prüfen. `npm run qstash:schedule` lädt `.env.local`. Im Demo-Modus haben gesetzte `DEMO_*`-Werte Vorrang. Das Skript sucht nach dem Label. Findet es keinen Treffer, legt es einen neuen Zeitplan an. Ein geändertes Label kann so einen zweiten aktiven Zeitplan erzeugen.

```bash
npm run qstash:schedule
```

Standardmäßig ruft QStash `POST /api/internal/push/dispatch` von Montag bis Freitag alle 15 Minuten auf, erstmals um 06:00 Uhr und zuletzt um 19:45 Uhr (`APP_TIMEZONE`, standardmäßig `Europe/Berlin`). Im Demo-Modus gilt standardmäßig ein Minutentakt.

### Wichtige Hinweise

- 🕒 Dispatch-Fenster: **Mo–Fr, 06:00–19:59 Uhr**
- 🧠 Delta-Logik: Nur neue oder geänderte Treffer erzeugen eine Benachrichtigung. Der reguläre Lauf liest den gespeicherten Stand einmal für alle betroffenen Nutzer und verarbeitet bis zu acht Nutzer parallel. Pro Nutzer bleibt die Reihenfolge der Tage erhalten.
- Liefert WebUntis ein anderes Datum oder läuft ein Import, bleibt der Stand dieses Tages unverändert. Andere verfügbare Tage werden verarbeitet. Ein gültiger leerer Plan löscht den bisherigen Stand für diesen Tag.
- Scheitert der Abruf oder die Verarbeitung der Quelldaten, antwortet der Lauf vor dem Versand und vor Datenbankänderungen mit HTTP 503.
- 🚫 `localhost` ist für QStash ohne Tunnel nicht direkt erreichbar

---

## 🧪 Manuelle Tests

Nur in einer isolierten Testumgebung mit eigenen Testgeräten verwenden. Ohne Nutzerfilter erreicht der Aufruf alle berechtigten Nutzer.

### Force-Dispatch

```bash
curl -X POST "https://your-domain.example/api/internal/push/dispatch?force=1" \
  -H "Authorization: Bearer <PUSH_CRON_SECRET>"
```

### Gezielt testen (ein User, nur iOS, mit Push-Summary)

```bash
curl -X POST "https://your-domain.example/api/internal/push/dispatch?force=1&userEmail=test@example.com&device=ios&sendUnchanged=1" \
  -H "Authorization: Bearer <PUSH_CRON_SECRET>"
```

- An schulfreien Tagen bleibt der Versand aus. Der letzte Schultag vor einem freien Wochentag kündigt keine Änderungen hinter dieser Pause an. Ein normales Wochenende unterbricht die Vorschau nicht.
- Am ersten Schultag nach der Pause wird zusätzlich der heutige Plan geprüft. Danach gilt wieder die Vorschau auf ein oder zwei kommende Schultage. Die optionale Vordergrundprüfung berücksichtigt heute und dieselbe Vorschau.
- Standardmäßig löst nur ein neuer oder geänderter Satz relevanter Treffer pro Schultag eine Push-Nachricht aus.
- `sendUnchanged=1` sendet auch bei unveränderten Treffern. Tage ohne Treffer bleiben stumm.
- `force=1` überspringt das Versandzeitfenster.
- `force=1&sendUnchanged=1` fasst die verfügbaren Vorschautage pro Nutzer zusammen. Geeignete Geräte erhalten die Gesamtzahl oder einen Hinweis auf fehlende Treffer. Ohne verfügbare Vorschautage entfällt die Nachricht.

---

## 👨‍💼 Admin-Setup (First Run)

- Solange kein Admin existiert, kann sich nur die erste nicht leere Adresse aus der kommagetrennten Liste `ADMIN_EMAILS` registrieren. Sie erhält die Rolle `ADMIN`. Andere Adressen erhalten `403`, bei leerer Liste antwortet die Registrierung mit `503`.
- Die App prüft den Besitz der Adresse nicht. Schließe die Erstregistrierung vor der öffentlichen Freigabe ab.
- Sobald ein Admin existiert, erhalten alle neuen Konten die Rolle `USER`, auch bei einem Eintrag in `ADMIN_EMAILS`. Ein bestehender Admin kann unter `/stundenplan/admin` mit **Zu ADMIN** weitere Admins ernennen.
- Ist das Lehrerverzeichnis leer, lege unter `/stundenplan/admin-setup` mindestens eine Lehrkraft an. Eine E-Mail-Domain musst du dafür nicht einrichten.
- Danach im Admin-Bereich:
  - Lehrer-Kürzel verwalten
  - User-Rollen/Notification-Status verwalten
  - Push-Tests ausführen

---

## 🧭 Relevante Routen

- `/` öffentliche Ansicht
- `/stundenplan` Root-Redirect
- `/stundenplan/login`
- `/stundenplan/register`
- `/stundenplan/onboarding`
- `/stundenplan/dashboard` lädt die erste Ansicht serverseitig und privat. Der Tageswechsel aktualisiert die URL im Browser. Den Zugriff auf den persönlichen Bereich prüft der Server.
- `/stundenplan/stundenplan`
- `/stundenplan/settings`
- `/stundenplan/admin`

---

## ⌨️ Command Menu

- Öffnen auf allen Seiten mit `Cmd + K` (macOS) oder `Ctrl + K` (Windows/Linux)
- Basisaktionen: Home, Dashboard, Suche
- Auth-Aktionen: Login/Register oder Logout/Settings/Stundenplan (abhängig von Session)
- Admin-Aktionen: Admin Panel + Admin Setup (nur Rolle `ADMIN`)
- Debug-Aktion: `Generate test data` nur bei `APP_MODE=demo` und Rolle `ADMIN` (öffnet `/stundenplan/admin`)

---

## ✅ Qualität

```bash
npm run lint
npm run test:run
npm run build
```

---

## 🚢 Deployment

### Vercel

- Env-Variablen setzen
- `APP_BASE_URL` auf die produktive URL setzen
- Vor einer Änderung des Zeitplans die Hinweise zur QStash-Einrichtung oben beachten.
- `sh scripts/vercel-ignore-build.sh` vergleicht den aktuellen Commit mit dem letzten erfolgreichen Deployment. Vercel überspringt den Build nur bei Änderungen an Markdown im Projektstamm oder an `.md`, `.rst`, `.pdf` und `.mmd` unter `docs/`. Fehlt eine verlässliche Vergleichsbasis, wird gebaut. Die Regel lässt sich mit `sh scripts/vercel-ignore-build.test.sh` testen.

### Self-hosted

- Node.js 22.22.2+ (22.x), 24.15+ (24.x) oder ab 26
- PostgreSQL
- HTTPS-Domain (öffentlich erreichbar)
- Build + Run:

```bash
npm run build
npm run start
```

---

## 🔒 Sicherheit

- Keine Secrets committen
- Nur `.env.local`/Secret Manager verwenden
- `AUTH_SECRET` und `PUSH_CRON_SECRET` stark und einzigartig setzen
- CSRF / Request-Integrity:
  - Produktion (`NODE_ENV=production`, nicht Demo): mutierende Cookie-Auth-APIs verlangen Same-Origin (`Origin`/`Referer`), sonst `403`
  - Demo (`APP_MODE=demo`): Request-Integrity-Checks sind absichtlich gelockert
  - Entwicklung (nicht Produktion): permissiv für lokale Workflows
- Abuse-Throttling:
  - Registrierung (`/api/auth/register`) limitiert auf IP + E-Mail und antwortet bei Überschreitung mit `429` + `Retry-After`
  - Login (Credentials) limitiert auf IP + E-Mail/IP und verweigert bei Überschreitung weitere Versuche

### Prisma 7 und PostgreSQL

Der Build generiert den Client unter `src/generated/prisma`. Nach einem frischen
Checkout vor dem ersten lokalen Start oder Typcheck `npm run prisma:generate`
ausführen. Ohne lokale Datenbank genügt für den Typcheck `npm run prebuild`.
Die CLI verwendet `prisma.config.ts`. Die App verwendet den PostgreSQL-Adapter
und berücksichtigt `schema` und `connection_limit` in der URL. Im Demo-Modus
hat `DEMO_DATABASE_URL` weiterhin Vorrang.

Prisma 7.10.1 pinnt zwei verwundbare Pakete. Die Overrides in `package.json`
und `pnpm-workspace.yaml` heben Effect für `@prisma/config` auf 3.22.6 und
mysql2 für die Prisma-CLI auf 3.27.0 an. Beide Lockfiles synchron halten und
die Overrides entfernen, sobald Prisma gepatchte Versionen verwendet.

---

## 📄 Lizenz

[MIT](./LICENSE)

---

## 🧪 Demo Mode V2

- Quickstart: [Demo-Info](./Demo-Info.md)
- Full setup + rollout runbook: [docs/DEMO_RUNBOOK.md](./docs/DEMO_RUNBOOK.md)
- Recommended start point: read `Demo-Info.md` first, then follow `docs/DEMO_RUNBOOK.md` for full setup, testing, scheduler usage, and merge workflow.
