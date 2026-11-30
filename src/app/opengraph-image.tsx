import { ImageResponse } from 'next/og';

export const alt = 'FDS Vertretungsplan – Friedrich-Dessauer-Schule Limburg';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        padding: '76px',
        background: '#0d1720',
        color: '#f4f8fa',
        justifyContent: 'space-between',
        borderTop: '12px solid #60c6ab',
      }}
    >
      <div style={{ display: 'flex', fontSize: 26, color: '#9ed8cb' }}>
        fds.devbrew.dev
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ display: 'flex', fontSize: 76, fontWeight: 700 }}>
          FDS Vertretungsplan
        </div>
        <div style={{ display: 'flex', fontSize: 34, color: '#c5d1da' }}>
          Friedrich-Dessauer-Schule Limburg
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 26, color: '#9ed8cb' }}>
        Dein Schultag. Deine Änderungen.
      </div>
    </div>,
    size
  );
}
