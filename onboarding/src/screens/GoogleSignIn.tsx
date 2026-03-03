import { useState } from 'react';
import Layout from '../components/Layout';
import ErrorBanner from '../components/ErrorBanner';

interface GoogleSignInProps {
  onConnected: (sessionToken: string) => void;
  alreadyConnected: boolean;
  error: string | null;
  onError: (error: string | null) => void;
}

export default function GoogleSignIn({
  onConnected,
  alreadyConnected,
  error,
  onError,
}: GoogleSignInProps) {
  const [loading, setLoading] = useState(false);

  if (alreadyConnected) {
    return (
      <Layout step={1}>
        <div style={{ color: 'var(--success)', fontSize: '2rem', marginBottom: 16 }}>
          ✓
        </div>
        <h2 style={{ fontSize: '1.3rem', marginBottom: 8 }}>Google Connected</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 24 }}>
          Your Google account is already linked.
        </p>
        <button
          onClick={() => onConnected(sessionStorage.getItem('sessionToken') || '')}
          style={{
            background: 'var(--accent)',
            color: '#000',
            border: 'none',
            borderRadius: 8,
            padding: '12px 32px',
            fontSize: '1rem',
            fontWeight: 600,
          }}
        >
          Continue
        </button>
      </Layout>
    );
  }

  const handleSignIn = async () => {
    setLoading(true);
    onError(null);
    try {
      const res = await fetch('/api/auth/google/url');
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        onError(data.error || 'Failed to get sign-in URL');
        setLoading(false);
      }
    } catch {
      onError('Failed to connect to NanoClaw API');
      setLoading(false);
    }
  };

  return (
    <Layout step={1}>
      <div className="screen-enter screen-active">
        <h1 style={{ fontSize: '2rem', marginBottom: 12 }}>Meet your agent</h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            fontSize: '1.05rem',
            marginBottom: 32,
            lineHeight: 1.5,
          }}
        >
          Connect your Google account to give your agent access to Gmail, Drive,
          and Calendar.
        </p>

        {error && <ErrorBanner message={error} onDismiss={() => onError(null)} />}

        <button
          onClick={handleSignIn}
          disabled={loading}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            width: '100%',
            maxWidth: 300,
            margin: '0 auto 24px',
            padding: '14px 24px',
            background: '#fff',
            color: '#333',
            border: 'none',
            borderRadius: 8,
            fontSize: '1rem',
            fontWeight: 500,
            opacity: loading ? 0.6 : 1,
          }}
        >
          <svg width="20" height="20" viewBox="0 0 48 48">
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
          {loading ? 'Connecting...' : 'Sign in with Google'}
        </button>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            alignItems: 'center',
            color: 'var(--text-secondary)',
            fontSize: '0.85rem',
          }}
        >
          <span>Gmail · Drive · Calendar · Sheets</span>
        </div>
      </div>
    </Layout>
  );
}
