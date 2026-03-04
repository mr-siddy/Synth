import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import QRCodeDisplay from '../components/QRCode';
import ErrorBanner from '../components/ErrorBanner';

interface ConnectWhatsAppProps {
  onConnected: () => void;
  alreadyConnected: boolean;
  error: string | null;
  onError: (error: string | null) => void;
}

export default function ConnectWhatsApp({
  onConnected,
  alreadyConnected,
  error,
  onError,
}: ConnectWhatsAppProps) {
  const [qrData, setQrData] = useState<string | null>(null);
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'connected'>(
    'connecting',
  );
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (alreadyConnected) {
      setStatus('connected');
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/api/whatsapp/qr`,
    );
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'qr') {
          setQrData(msg.data);
          setStatus('waiting');
          onError(null);
        } else if (msg.type === 'connected') {
          setStatus('connected');
          setTimeout(() => onConnected(), 800);
        } else if (msg.type === 'error') {
          onError(msg.message || 'WhatsApp connection failed');
        }
      } catch {
        // Ignore parse errors
      }
    };

    ws.onerror = () => {
      onError('WebSocket connection failed — is Synth Claw running?');
    };

    ws.onclose = () => {
      if (status !== 'connected') {
        setTimeout(() => {
          if (wsRef.current === ws) {
            onError('Connection lost. Refresh the page to try again.');
          }
        }, 2000);
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [alreadyConnected]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status === 'connected') {
    return (
      <Layout step={3}>
        <div style={{ color: 'var(--success)', fontSize: '3rem', marginBottom: 16 }}>
          ✓
        </div>
        <h2 style={{ fontSize: '1.3rem' }}>WhatsApp Connected</h2>
      </Layout>
    );
  }

  return (
    <Layout step={3}>
      <div className="screen-enter screen-active">
        <h1 style={{ fontSize: '1.8rem', marginBottom: 12 }}>
          Connect WhatsApp
        </h1>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 32, lineHeight: 1.5 }}>
          Open WhatsApp → Linked Devices → Scan this code
        </p>

        {error && <ErrorBanner message={error} onDismiss={() => onError(null)} />}

        {qrData ? (
          <div style={{ marginBottom: 24 }}>
            <QRCodeDisplay data={qrData} />
          </div>
        ) : (
          <div
            style={{
              width: 308,
              height: 308,
              margin: '0 auto 24px',
              background: 'var(--bg-surface)',
              borderRadius: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-secondary)',
            }}
          >
            Generating QR code...
          </div>
        )}

        <p
          style={{
            color: 'var(--accent)',
            fontSize: '0.9rem',
            animation: 'pulse 2s ease-in-out infinite',
          }}
        >
          Waiting for scan...
        </p>

        <style>{`
          @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.5; }
          }
        `}</style>
      </div>
    </Layout>
  );
}
