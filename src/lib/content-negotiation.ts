// Require an explicit Markdown preference; generic browser wildcards keep HTML.
export function prefersMarkdown(accept: string | null): boolean {
  const ranges = (accept ?? '')
    .toLowerCase()
    .split(',')
    .map((entry) => {
      const [type, ...parameters] = entry.trim().split(';');
      const q = parameters.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const quality = q ? Number(q.slice(2)) : 1;
      return {
        type,
        quality:
          Number.isFinite(quality) && quality >= 0 && quality <= 1
            ? quality
            : 0,
      };
    });
  const markdown = ranges.find((range) => range.type === 'text/markdown');
  if (!markdown || markdown.quality === 0) return false;
  const html =
    ranges.find((range) => range.type === 'text/html') ??
    ranges.find((range) => range.type === 'text/*') ??
    ranges.find((range) => range.type === '*/*');
  return markdown.quality >= (html?.quality ?? 0);
}
