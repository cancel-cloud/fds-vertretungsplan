export async function GET() {
  return new Response(
    '# 404 – Seite nicht gefunden\n\nDie angeforderte Seite existiert nicht.\n\n[Startseite](https://fds.devbrew.dev/) · [Agent-Hinweise](https://fds.devbrew.dev/llms.txt) · [Sitemap](https://fds.devbrew.dev/sitemap.xml)\n',
    {
      status: 404,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        Vary: 'Accept',
        'Cache-Control': 'no-store',
      },
    }
  );
}
