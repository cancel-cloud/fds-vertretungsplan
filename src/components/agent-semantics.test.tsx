import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MobileMenu } from '@/components/layout/mobile-menu';
import { GuestLoginPromoCard } from '@/components/stundenplan/guest-login-promo-card';
import { CalendarWidget } from '@/components/calendar-widget';
import { ImpressumContent } from '@/components/legal/impressum-content';
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
describe('public content semantics', () => {
  it('keeps navigation text out of the document heading hierarchy', () => {
    expect(
      renderToStaticMarkup(<MobileMenu isOpen={false} onClose={() => {}} />)
    ).not.toMatch(/<h[1-6]/);
  });
  it('uses sequential secondary headings for public sidebar content', () => {
    expect(
      renderToStaticMarkup(
        <GuestLoginPromoCard loginHref="/stundenplan/login" />
      )
    ).toContain('<h2');
    expect(
      renderToStaticMarkup(
        <CalendarWidget
          selectedDate={new Date(2026, 10, 30)}
          onDateSelect={() => {}}
        />
      )
    ).toContain('<h2');
  });
  it('uses the approved contact address in legal text and mail link', () => {
    const html = renderToStaticMarkup(<ImpressumContent />);
    expect(html).toContain('href="mailto:malven-02.taktik@icloud.com"');
    expect(html).not.toContain('info@devbrew.dev');
  });
});
