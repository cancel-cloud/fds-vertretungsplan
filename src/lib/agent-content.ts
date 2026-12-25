export { prefersMarkdown } from '@/lib/content-negotiation';
import type { DashboardSnapshot } from '@/types/dashboard';
import type { DashboardScope } from '@/lib/dashboard-scope';
import { processApiResponse, filterSubstitutions } from '@/lib/data-processing';
import { findRelevantSubstitutions } from '@/lib/schedule-matching';
import { formatLongDate, parseDateParam } from '@/lib/date-utils';

export const SITE_URL = 'https://fds.devbrew.dev';
export const applicationSchema = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'FDS Vertretungsplan',
  description:
    'Vertretungsplan für die Friedrich-Dessauer-Schule Limburg mit Tagesansicht, Suche und persönlicher Ansicht anhand des hinterlegten Stundenplans.',
  url: `${SITE_URL}/`,
  applicationCategory: 'EducationalApplication',
  operatingSystem: 'Web',
  inLanguage: 'de',
  creator: {
    '@type': 'Person',
    name: 'Lukas Dienst',
    url: `${SITE_URL}/impressum`,
  },
};

const escapeMarkdown = (value: string) =>
  value
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]()#+.!|~-])/g, '\\$1');

export function renderDashboardMarkdown(
  snapshot: DashboardSnapshot,
  scope: DashboardScope,
  search: string
): string {
  const { substitutions: source } = snapshot;
  const date = parseDateParam(snapshot.dateKey)!;
  const lines = [
    '# FDS Vertretungsplan',
    '',
    '> Vertretungen und Unterrichtsänderungen der Friedrich-Dessauer-Schule Limburg.',
    '',
    `## ${formatLongDate(date)}`,
    '',
    `Ansicht: ${scope === 'personal' ? 'Persönliche Vertretungen anhand deines Stundenplans' : 'Alle öffentlichen Vertretungen'}.`,
    `Datum: ${snapshot.dateKey}. Zeitzone: Europe/Berlin.`,
    `Abgerufen: ${source.fetchedAt}.`,
  ];
  if (source.isStale)
    lines.push(
      '',
      '**Achtung: Zwischengespeicherte Daten. Die Quelle ist aktuell nicht erreichbar; diese Angaben können veraltet sein.**'
    );
  if (snapshot.timetableError) {
    lines.push(
      '',
      `Persönliche Ansicht nicht verfügbar: ${escapeMarkdown(snapshot.timetableError)}`
    );
  } else if (source.error) {
    lines.push(
      '',
      `Vertretungsdaten nicht verfügbar: ${escapeMarkdown(source.error)}`
    );
  } else if (source.data?.type === 'meta') {
    lines.push(
      '',
      'Kein Vertretungsplan von der Quelle verfügbar. Daraus lässt sich nicht ableiten, dass kein Unterricht ausfällt.'
    );
  } else if (source.data?.type === 'substitution') {
    lines.push(
      `Datenstand laut Quelle: ${escapeMarkdown(source.data.lastUpdate || 'nicht angegeben')}.`
    );
    const rows = processApiResponse(source.data.rows);
    const visible =
      scope === 'personal'
        ? findRelevantSubstitutions(rows, snapshot.entries, date).map(
            (match) => match.substitution
          )
        : rows;
    const filtered = filterSubstitutions(visible, { search, categories: [] });
    if (scope === 'personal' && snapshot.entries.length === 0) {
      lines.push(
        '',
        'Kein persönlicher Stundenplan hinterlegt. Eine persönliche Zuordnung ist nicht möglich.'
      );
    } else if (filtered.length === 0) {
      lines.push(
        '',
        search
          ? 'Keine passenden Vertretungen für diese Suche.'
          : scope === 'personal'
            ? 'Keine passenden Vertretungen für deinen Stundenplan gemeldet.'
            : 'Keine Vertretungen für diesen Tag gemeldet.'
      );
    } else {
      lines.push(
        '',
        `${filtered.length} Einträge${search ? ` für die Suche „${escapeMarkdown(search)}“` : ''}:`,
        '',
        '| Stunde | Zeit | Klasse | Fach | Raum | Lehrkraft | Art | Hinweis |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |'
      );
      for (const row of filtered) {
        lines.push(
          `| ${[row.hours, row.time, row.group, row.subject, row.room, row.teacher, row.type, row.info].map(escapeMarkdown).join(' | ')} |`
        );
      }
    }
  }
  lines.push(
    '',
    '## Nutzung und Grenzen',
    '',
    'Die Vorschau beginnt am heutigen oder nächsten Schultag laut WebUntis und umfasst zwei weitere Schultage. Bis zu zwei frühere Schultage sind abrufbar. Es gelten die Angaben der Schule; fehlende oder nicht erreichbare Daten sind keine Bestätigung für regulären Unterricht.',
    '',
    `[Webansicht](${SITE_URL}/?date=${snapshot.dateKey}&scope=${scope}) · [Agent-Hinweise](${SITE_URL}/llms.txt) · [Impressum](${SITE_URL}/impressum) · [Datenschutz](${SITE_URL}/datenschutz)`,
    ''
  );
  return lines.join('\n');
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
