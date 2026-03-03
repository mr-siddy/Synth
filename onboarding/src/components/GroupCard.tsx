interface GroupCardProps {
  name: string;
  participantCount: number;
  selected: boolean;
  onClick: () => void;
}

export default function GroupCard({
  name,
  participantCount,
  selected,
  onClick,
}: GroupCardProps) {
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '14px 16px',
        background: selected ? 'var(--accent-dim)' : 'var(--bg-surface)',
        border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 10,
        color: 'var(--text-primary)',
        fontSize: '0.95rem',
        transition: 'all 150ms ease',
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
      <span style={{ fontWeight: 500 }}>{name}</span>
      {participantCount > 0 && (
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
          {participantCount} members
        </span>
      )}
    </button>
  );
}
