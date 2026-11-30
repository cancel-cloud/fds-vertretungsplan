# Agent readiness — 30. November 2026

## Umsetzung

- Die Startseite lädt einen begrenzten Tagesdatensatz auf dem Server. Dieselbe Abfrage bedient HTML, Markdown und die JSON-API. Die bestehende API behält Datumsvalidierung, Rate-Limit, Quellencache, Stale-Fallback und Analytics bei.
- Gäste sehen alle öffentlichen Vertretungen. Angemeldete Nutzer starten persönlich; `scope=all` bleibt verfügbar. Stundenplaneinträge werden ausschließlich anhand der authentifizierten Nutzer-ID abgefragt. Nur die benötigten Benutzerfelder werden serialisiert, keine Passwort-Hashes. Keine persönlichen Antworten werden öffentlich gecacht.
- Query-Datum, Berlin-Zeitzone, Schulwochenenden, Demo-Zeitraum und persönliche Push-Zieldaten werden berücksichtigt. Datenstand und ein Stale-Hinweis sind sichtbar. Nach acht Sekunden ohne Antwort liefert die Erstansicht einen Fehler mit Wiederholungsmöglichkeit; ein Quellenausfall wird nicht als leerer Plan ausgegeben.
- Die initiale Gastansicht liegt ohne verzögerte Suspense-Ladegrenze im Hauptinhalt. Das ist erforderlich, damit der Inhalt auch mit deaktiviertem JavaScript sichtbar bleibt.
- `Accept: text/markdown` auf `/` liefert Markdown, `Content-Type: text/markdown; charset=utf-8`, `Vary: Accept, Cookie` und `Cache-Control: private, no-store`. Explizite Accept-Präferenzen und q=0 werden respektiert. HTML und echte RSC-Navigationen bleiben erhalten.
- Unbekannte Markdown-URLs erhalten eine echte 404 mit Wiederherstellungslinks. Eine Fallback-Rewrite greift erst nach den realen Routen; Browser behalten die normale Next.js-404. Der interne Routinghinweis wird im Middleware-Code abgeleitet, nicht vom Client übernommen.
- `llms.txt` dokumentiert Anwendungsfälle, öffentliche Abfragen, Parameter, Aktualität, Vorschaugrenzen, Fehler und Betreiberkontakt. Es ist kein Berechtigungsmechanismus.
- SoftwareApplication-JSON-LD beschreibt die Anwendung und ihren tatsächlichen Urheber. Sichere JSON-Serialisierung verhindert Script-Endsequenzen. Open Graph enthält Titel, Beschreibung, Typ und ein 1200 × 630 Pixel großes PNG unter `/opengraph-image`.
- Menütext zählt nicht mehr als Dokumentüberschrift; Kalender und Account-Hinweise verwenden H2. Gestaltung und vorhandene deutsche Rechtsseiten bleiben erhalten. Impressum und Footer nutzen `malven-02.taktik@icloud.com`.

## Verifikation

- `npm run test:run`: **278 Tests in 52 Dateien bestanden**.
- `npm run lint`: ohne Warnungen oder Fehler.
- `npx tsc --noEmit`: bestanden.
- `npm run build`: Produktionsbuild mit dem regulären Turbopack-Befehl bestanden. Die bestehende Middleware-Konvention erzeugt weiterhin den Next.js-Hinweis zur Umbenennung in Proxy; diese Migration ist nicht Teil der Änderung.
- Lokaler Produktionsserver mit synthetischen Benutzern A/B, isolierten Sitzungen und einer synthetischen WebUntis-Antwort; keine Produktivdatenbank wurde für diese Tests beschrieben.
- HTTP: öffentliche/persönliche HTML- und Markdown-Ansichten, vollständige Ansicht nach Anmeldung, Accept-Präferenzen, HEAD, echte RSC-Antworten, beide 404-Formate, manipulierter Routinghinweis, JSON-API und Datumsgrenze geprüft.
- `/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/opengraph-image`, `/impressum` und `/datenschutz` liefern die erwarteten Status- und Inhaltstypen. JSON-LD im gelieferten HTML ist parsbar; PNG und Open-Graph-Tags sind vorhanden.
- Browser mit JavaScript: Konto A sieht A, Konto B sieht B; `scope=all` zeigt beide. Tageswechsel und Suchfilter funktionieren. Bei 390 Pixel Breite entsteht kein horizontaler Überlauf.
- Browser ohne JavaScript: Gast sieht A und B; Konto A nur A, Konto B nur B. Der Streaming-Regressionsfall wurde zunächst mit wiederhergestellter alter Ladegrenze reproduziert und anschließend grün verifiziert.
- Die lokalen Vercel-Analytics- und Speed-Insights-Skripte liefern außerhalb Vercel erwartungsgemäß 404. Es wurden keine Hydration-Fehler beobachtet.

## Verbleibende Grenzen

Diese Next.js-Version überschreibt bei App-Router-HTML-Antworten das in Middleware gesetzte `Vary` mit ihren eigenen RSC-Headern. Markdown liefert `Vary: Accept` korrekt. HTML und Markdown der Startseite sind deshalb ausdrücklich `private, no-store`; auch Browser-404-Antworten werden nicht gespeichert. Vor einer zukünftigen Freigabe für Shared Caching muss die HTML-Vary-Abweichung auf Framework-/Hosting-Ebene behoben und mit echten HTTP-Antworten geprüft werden. Kein Framework-Monkeypatch wurde eingeführt. Siehe auch [Next.js-Issue 85852](https://github.com/vercel/next.js/issues/85852).

Das bestehende Client-Caching öffentlicher Daten bleibt erhalten. Die initialen Props einer persönlichen Ansicht enthalten den öffentlichen Tagesdatensatz für den bestehenden clientseitigen Ansichtswechsel; die gerenderte persönliche Trefferliste und die geladenen Stundenplandaten sind nutzerbezogen.

## Search Console

Am 30. November 2026 wurde die vorhandene Property `https://fds.devbrew.dev/` über die Composio CLI gelesen:

- Indexierung und Crawling erlaubt, Abruf erfolgreich.
- Gespeicherter Coverage-Status: **Soft 404**; letzter dort vermerkter Crawl: **26. Juli 2026, 21:05:47 UTC**. Das ist ein historischer Indexbefund, kein neuer Live-Crawl.
- Für den 1.–27. November 2026 lieferte die Abfrage nach Suchanfragen keine Zeilen. Daraus ergibt sich keine verifizierte aktuelle Top-10-Position.

Nach Deployment die Startseite erneut in Search Console prüfen und eine Indexierung anfordern. Danach einen frischen Is-Agentic-Scan auswerten. Vorhandene deutsche Rechtsseiten benötigen keine englischen Duplikate; zusätzliche Firmen- oder Adressschemas werden nicht allein zur Score-Optimierung ergänzt.

Die Änderungen sind als [Vercel-Preview](https://fds-vertretungsplan-git-codex-agent-readiness-devbrew-team.vercel.app/) verfügbar, aber noch nicht produktiv deployed. Ein neuer Produktionsscore und echte Produktionsantworten nach Deployment sind daher noch nicht verifiziert. Es werden keine neuen Umgebungsvariablen benötigt.

## Kalender-Revision und persönlicher Preview-Test

Der Hinweis auf die Vorschaugrenze liegt jetzt hinter einem Info-Symbol unten rechts außerhalb des Datumsrasters. Er öffnet per Hover, Tastaturfokus oder Tippen und schließt per erneutem Tippen, Escape oder Wegklicken. Der geschlossene Hinweis belegt keine Kalenderzellen. Acht Kalendertests decken die neue Bedienung und die unveränderte Datumsauswahl ab.

Mit dem angemeldeten Nutzer wurde auf der Preview ein vorübergehender Eintrag für eine tatsächlich gemeldete Vertretung am 1. Dezember angelegt. Die persönliche Ansicht zeigte genau den passenden Treffer, auch bei einem vollständigen Aufruf der Startseite. Danach wurde der Testeintrag entfernt und gespeichert; die erneut geladene Stundenplantabelle stimmte mit dem zuvor gesicherten Original überein. Die vorhandenen Einträge wurden nicht bearbeitet. Beim Speichern aktualisiert die Anwendung wie üblich ihre Vorlagenhistorie.

Browserprüfung des neuen Kalenderhinweises auf dem lokalen Produktionsbuild: Desktop-Einblendung und Position sowie mobiler Kalenderdialog bei 390 × 844 Pixeln einschließlich Öffnen und Schließen per Tippen erfolgreich. Die vollständige Testsuite umfasst jetzt **281 bestandene Tests**; Lint, TypeScript und Produktionsbuild sind erfolgreich.
