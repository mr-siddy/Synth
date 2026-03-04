import { useState } from 'react';
import Layout from '../components/Layout';
import MessengerCard from '../components/MessengerCard';
import ErrorBanner from '../components/ErrorBanner';

interface PickMessengerProps {
  onSelected: (messenger: 'whatsapp' | 'telegram') => void;
  error: string | null;
  onError: (error: string | null) => void;
}

export default function PickMessenger({
  onSelected,
  error,
  onError,
}: PickMessengerProps) {
  const [selected, setSelected] = useState<'whatsapp' | 'telegram' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleContinue = async () => {
    if (!selected) return;
    setSubmitting(true);
    onError(null);
    try {
      const res = await fetch('/api/onboarding/messenger', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': sessionStorage.getItem('sessionToken') || '',
        },
        body: JSON.stringify({ messenger: selected }),
      });
      const data = await res.json();
      if (res.ok) {
        onSelected(selected);
      } else {
        onError(data.error || 'Failed to save choice');
        setSubmitting(false);
      }
    } catch {
      onError('Failed to connect to server');
      setSubmitting(false);
    }
  };

  return (
    <Layout step={2}>
      <div className="screen-enter screen-active">
        <h1 style={{ fontSize: '1.8rem', marginBottom: 12 }}>
          Pick your messenger
        </h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            marginBottom: 32,
            lineHeight: 1.5,
          }}
        >
          Choose where your assistant will live.
        </p>

        {error && <ErrorBanner message={error} onDismiss={() => onError(null)} />}

        <div style={{ display: 'flex', gap: 16, marginBottom: 32 }}>
          <MessengerCard
            title="WhatsApp"
            description="Scan a QR code to connect"
            icon={<span>💬</span>}
            selected={selected === 'whatsapp'}
            onClick={() => setSelected('whatsapp')}
          />
          <MessengerCard
            title="Telegram"
            description="One click — open in Telegram"
            icon={<span>✈️</span>}
            selected={selected === 'telegram'}
            onClick={() => setSelected('telegram')}
          />
        </div>

        <button
          onClick={handleContinue}
          disabled={!selected || submitting}
          style={{
            width: '100%',
            padding: '14px 32px',
            background: selected ? 'var(--accent)' : 'var(--bg-surface)',
            color: selected ? '#000' : 'var(--text-secondary)',
            border: 'none',
            borderRadius: 8,
            fontSize: '1rem',
            fontWeight: 600,
            cursor: selected && !submitting ? 'pointer' : 'not-allowed',
            opacity: submitting ? 0.5 : 1,
          }}
        >
          {submitting ? 'Saving...' : 'Continue'}
        </button>
      </div>
    </Layout>
  );
}
