import { describe, expect, it } from 'vitest';
import { GET } from './route';
describe('unknown URL representation', () => {
  it('returns a real Markdown 404 with recovery links', async () => {
    const response = await GET();
    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toContain('text/markdown');
    expect(response.headers.get('Vary')).toContain('Accept');
    expect(await response.text()).toContain('/llms.txt');
  });
});
