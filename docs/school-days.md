# Datumsauswahl

Die Berliner Tagesgrenze gilt für Gäste und angemeldete Nutzer. Der Monitor liefert für das heutige Datum den ersten Schultag ab heute. Maßgeblich ist das zurückgegebene Feld `date`, auch wenn `showingNextDate` falsch ist. Ein Import oder Ausfall bestätigt keinen freien Tag.

Für die Kalenderansicht lädt der Server relativ zu diesem Schultag die WebUntis-Offsets −2, −1, +1 und +2 parallel. So bleiben die letzten Schultage vor einer Pause erreichbar. Identische Anfragen teilen sich laufende Abrufe und den 30-Sekunden-Cache pro Instanz. Nur Datumsverweise stehen unter der Anfrage, die Zeilen unter dem gelieferten Datum. Bei einem Ausfall sind bis zu 30 Minuten alte Daten gekennzeichnet.

Für die Nachbartage wartet der Server nach dem Basisplan höchstens 1,5 Sekunden. Ist ein Nachbartag nicht bestätigt, enthält die Antwort nur bestätigte Tage und `calendarIncomplete: true`. Ein gezielt angefragter, fehlender Tag liefert HTTP 503. „Erneut laden“ aktualisiert das Fenster. Eine Lücke bei den Abrufen belegt keine Unterrichtspause.

Die öffentliche API interpretiert `dateOffset` weiterhin in Kalendertagen. Mit `window=1` liefert sie zusätzlich die sortierten Schultage in `schoolDays`. Freie Tage im Fenster führen zum nächsten Schultag. Außerhalb weist die API Anfragen ab, die Webansicht begrenzt alte Links auf den Fensterrand. Im Demo-Modus gilt weiterhin der feste Demo-Zeitraum.

## Benachrichtigungen

Der Versand fragt zuerst den heutigen Plan ab. Liegt das bestätigte Datum später, endet der Lauf mit HTTP 200 und `no-school-today`. Ein Import ist separat gekennzeichnet. Bei einem Fehler endet der Lauf vor Versand und Zustandsänderungen mit HTTP 503.

Liefert der vorige Wochentag den heutigen Plan, ist heute der erste Schultag nach einer Pause. Dann kommt heute zur üblichen Vorschau hinzu. Ein Montag nach einem regulären Freitag ist kein solcher Fall. In der Vorschau beendet der erste übersprungene Wochentag den zulässigen Zeitraum. Ein Treffer wird nur gegen den Zustand des jeweiligen Nutzers und des tatsächlich gelieferten Tages geprüft. Ein leerer Plan löscht ausschließlich den zugehörigen Zustand.

Die optionale Prüfung im geöffneten Browser berücksichtigt wie bisher auch heute. Sie überspringt Wochenenden bei der Vorschau und beendet die Prüfung bei einer Lücke oder bei nicht verfügbaren bzw. veralteten Daten. Der Demo-Zeitraum bleibt unverändert.
