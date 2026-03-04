import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import ErrorBanner from '../components/ErrorBanner';

interface ConnectTelegramProps {
  onConnected: () => void;
  error: string | null;
  onError: (error: string | null) => void;
}

export default function ConnectTelegram({
  onConnected,
  error,
  onError,
}: ConnectTelegramProps) {
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sessionToken = sessionStorage.getItem('sessionToken') || '';

    // Fetch the deep link URL
    fetch('/api/onboarding/telegram/link', {
      headers: { 'X-Session-Token': sessionToken },
    })
      .then((res) => res.json())
      .then((data) => {
        setLinkUrl(data.url);
        setLoading(false);
      })
      .catch(() => {
        onError('Failed to generate Telegram link');
        setLoading(false);
      });

    // Listen for linking via WebSocket — connect directly to Gateway (port 4000)
    // to avoid Vite proxy issues with WebSocket upgrades
    const ws = new WebSocket(
      `ws://localhost:4000/api/onboarding/telegram/status?session=${sessionToken}`,
    );

    ws.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'linked') {
        // Call onboarding/complete to start the container before advancing
        try {
          await fetch('/api/onboarding/complete', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Session-Token': sessionToken,
            },
          });
        } catch {
          // Container start may fail but linking succeeded — proceed anyway
        }
        onConnected();
      } else if (data.type === 'error') {
        console.warn('Telegram status WS:', data.message);
      }
    };

    ws.onerror = () => {
      console.warn('Telegram status WebSocket error — will retry on link click');
    };

    return () => {
      ws.close();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Layout step={3}>
      <div className="screen-enter screen-active">
        <h1 style={{ fontSize: '1.8rem', marginBottom: 12 }}>
          Connect Telegram
        </h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            marginBottom: 32,
            lineHeight: 1.5,
          }}
        >
          Click the button below to open Synth on Telegram.
        </p>

        {error && <ErrorBanner message={error} onDismiss={() => onError(null)} />}

        {loading ? (
          <p style={{ color: 'var(--text-secondary)' }}>Generating link...</p>
        ) : linkUrl ? (
          <>
            <a
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-block',
                padding: '16px 40px',
                background: '#2AABEE',
                color: '#fff',
                borderRadius: 8,
                fontSize: '1.1rem',
                fontWeight: 600,
                textDecoration: 'none',
                marginBottom: 32,
              }}
            >
              Open Synth on Telegram
            </a>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 12,
                color: 'var(--text-secondary)',
                fontSize: '0.9rem',
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  animation: 'pulse 1.5s ease-in-out infinite',
                }}
              />
              Waiting for connection...
            </div>

            <style>{`
              @keyframes pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.3; }
              }
            `}</style>
          </>
        ) : (
          <p style={{ color: 'var(--error)' }}>Failed to generate link</p>
        )}
      </div>
    </Layout>
  );
}
