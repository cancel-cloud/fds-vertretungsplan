UML-Diagramme und Abläufe
=============================

Die Diagramme zeigen das Projekt aus drei Perspektiven: Nutzung, Struktur und
Laufzeit. [#s06_1]_

Use-Case-Diagramm
-----------------

Das Use-Case-Diagramm zeigt die Nutzerperspektive mit den externen Akteuren
WebUntis und PostHog.

.. uml:: ../uml/usecase.puml
   :caption: Use Cases für Nutzung, Datenabruf und Rechtsseiten

Klassendiagramm
---------------

Das Klassendiagramm zeigt die wichtigsten Module und vor allem ihre
Kommunikation. Im Mittelpunkt stehen drei Wege:

1. Die Seite bzw. das Dashboard initiiert Nutzeraktionen.
2. Der Hook kapselt Client-Zustand, Cache und Datenabruf.
3. API-Routen und Services sprechen mit WebUntis, Prisma oder dem Push-System.

Die Schichten sind klar getrennt: UI-Komponenten sprechen nie direkt mit
externen Systemen, sondern über Hooks, API-Routen und abgegrenzte Services.

.. uml:: ../uml/classdiagram.puml
   :caption: Modulorientiertes Klassendiagramm

Objektdiagramm
--------------

Das Objektdiagramm zeigt eine konkrete Laufzeitsicht mit realen Instanzen.
Anders als das Klassendiagramm beschreibt es keine allgemeinen Modultypen,
sondern einen beispielhaften Betriebszustand.

.. mermaid::

   flowchart LR
       session["session: UserSession\nrole=USER"]
       dashboard["dashboard: DashboardClient\nscope=personal"]
       hook["hook: useSubstitutions\ncacheKey=20260313"]
       subsApi["subsApi: /api/substitutions"]
       untis["untis: WebUntis"]
       settings["settings: UserSettingsPanel\npush=true"]
       schedule["dispatchJob: QStash\ncron=15min"]
       pushApi["pushApi: /api/internal/push/dispatch"]

       session --> dashboard
       dashboard --> hook
       hook --> subsApi
       subsApi --> untis
       session --> settings
       schedule --> pushApi
       pushApi --> untis

Neben dem sichtbaren Dashboard existiert im Hintergrund ein zweiter Laufpfad
über QStash und die Push-API.

Sequenzdiagramm: Push-Dispatch
------------------------------

Das Sequenzdiagramm zeigt den zentralen Hintergrundprozess: den
Push-Dispatch-Zyklus, der montags bis freitags zwischen 06:00 und 19:45 Uhr
alle 15 Minuten prüft, ob Nutzer über geänderte Vertretungen benachrichtigt
werden müssen.

Vor dem Abgleich prüft die Anwendung die Antwort für jeden angefragten
Tag. Bei abweichendem Datum oder laufendem Import überspringt sie diesen
Tag und behält seinen gespeicherten Stand bei. Scheitert der Abruf oder
die Verarbeitung der Quelldaten, endet der Lauf mit HTTP 503, bevor die
Anwendung Nachrichten versendet oder Daten ändert.

Für die verfügbaren Tage liest die Anwendung den bisherigen Stand in
einer gemeinsamen Abfrage. Sie verarbeitet bis zu acht Nutzer gleichzeitig
und die Tage jedes Nutzers der Reihe nach. Ein gültiger leerer Plan
entfernt den bisherigen Benachrichtigungsstand des Tages.

.. uml:: ../uml/sequence_push.puml
   :caption: Sequenzdiagramm des Push-Dispatch-Zyklus

Der Ablauf zeigt die drei möglichen Ergebnisse der Delta-Logik: Senden bei
neuem oder geändertem Fingerprint, Überspringen bei unverändertem Stand und
Auflösen, wenn keine relevanten Vertretungen mehr vorliegen.

.. [#s06_1] Vgl. Kleuker (2018), Kap. 3-5: UML-Notation für
   Anwendungsfall-, Klassen- und Objektdiagramme.
