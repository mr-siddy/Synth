import Layout from '../components/Layout';

export default function Complete() {
  return (
    <Layout step={3}>
      <div className="screen-enter screen-active" style={{ paddingTop: 40 }}>
        <div
          style={{
            width: 80,
            height: 80,
            borderRadius: '50%',
            background: 'rgba(0, 255, 136, 0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 24px',
            boxShadow: '0 0 40px rgba(0, 255, 136, 0.2)',
            animation: 'glow-pulse 2s ease-in-out infinite',
          }}
        >
          <span style={{ color: 'var(--success)', fontSize: '2.5rem' }}>✓</span>
        </div>

        <h1 style={{ fontSize: '2rem', marginBottom: 12 }}>You're all set!</h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            fontSize: '1.05rem',
            marginBottom: 32,
            lineHeight: 1.5,
          }}
        >
          Your agent is ready and will introduce itself in the group. You can
          close this page.
        </p>

        <a
          href="https://wa.me"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-block',
            padding: '14px 32px',
            background: 'var(--accent)',
            color: '#000',
            borderRadius: 8,
            fontSize: '1rem',
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          Open WhatsApp
        </a>

        <style>{`
          @keyframes glow-pulse {
            0%, 100% { box-shadow: 0 0 40px rgba(0, 255, 136, 0.2); }
            50% { box-shadow: 0 0 60px rgba(0, 255, 136, 0.35); }
          }
        `}</style>
      </div>
    </Layout>
  );
}
