# Datumsauswahl

Die Berliner Tagesgrenze gilt für Gäste und angemeldete Nutzer. Der Monitor liefert für das heutige Datum den ersten Schultag ab heute. Maßgeblich ist das zurückgegebene Feld `date`, auch wenn `showingNextDate` falsch ist. Ein Import oder Ausfall bestätigt keinen freien Tag.

Für die Kalenderansicht lädt der Server relativ zu diesem Schultag die WebUntis-Offsets −2, −1, +1 und +2 parallel. So bleiben die letzten Schultage vor einer Pause erreichbar. Identische Anfragen teilen sich laufende Abrufe und den 30-Sekunden-Cache pro Instanz. Nur Datumsverweise stehen unter der Anfrage, die Zeilen unter dem gelieferten Datum. Bei einem Ausfall sind bis zu 30 Minuten alte Daten gekennzeichnet.

Für die Nachbartage wartet der Server nach dem Basisplan höchstens 1,5 Sekunden. Ist ein Nachbartag nicht bestätigt, enthält die Antwort nur bestätigte Tage und `calendarIncomplete: true`. Ein gezielt angefragter, fehlender Tag liefert HTTP 503. „Erneut laden“ aktualisiert das Fenster. Eine Lücke bei den Abrufen belegt keine Unterrichtspause.

Die öffentliche API interpretiert `dateOffset` weiterhin in Kalendertagen. Mit `window=1` liefert sie zusätzlich die sortierten Schultage in `schoolDays`. Freie Tage im Fenster führen zum nächsten Schultag. Außerhalb weist die API Anfragen ab, die Webansicht begrenzt alte Links auf den Fensterrand. Im Demo-Modus gilt weiterhin der feste Demo-Zeitraum.
