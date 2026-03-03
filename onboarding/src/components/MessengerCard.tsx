interface MessengerCardProps {
  name: string;
  description: string;
  icon: React.ReactNode;
  selected: boolean;
  onClick: () => void;
}

export default function MessengerCard({
  name,
  description,
  icon,
  selected,
  onClick,
}: MessengerCardProps) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12,
        padding: '32px 24px',
        background: selected ? 'var(--accent-dim)' : 'var(--bg-surface)',
        border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 12,
        cursor: 'pointer',
        flex: 1,
        minWidth: 160,
        transition: 'all 150ms ease',
        color: 'var(--text-primary)',
      }}
      onMouseEnter={(e) => {
        if (!selected) {
          e.currentTarget.style.background = 'var(--bg-surface-hover)';
          e.currentTarget.style.borderColor = 'var(--accent)';
        }
      }}
      onMouseLeave={(e) => {
        if (!selected) {
          e.currentTarget.style.background = 'var(--bg-surface)';
          e.currentTarget.style.borderColor = 'var(--border)';
        }
      }}
    >
      <div style={{ fontSize: '2.5rem' }}>{icon}</div>
      <div style={{ fontSize: '1.1rem', fontWeight: 600 }}>{name}</div>
      <div
        style={{
          fontSize: '0.85rem',
          color: 'var(--text-secondary)',
          lineHeight: 1.4,
        }}
      >
        {description}
      </div>
    </button>
  );
}
