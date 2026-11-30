import type { Metadata } from 'next';
import { Suspense } from 'react';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: true,
  },
};

export default function StundenplanLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="p-6">Lade…</div>}>{children}</Suspense>;
}
