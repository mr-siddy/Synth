interface StepIndicatorProps {
  current: number;
  total: number;
}

export default function StepIndicator({ current, total }: StepIndicatorProps) {
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      {Array.from({ length: total }, (_, i) => {
        const isActive = i + 1 === current;
        const isComplete = i + 1 < current;
        return (
          <div
            key={i}
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: isActive
                ? 'var(--accent)'
                : isComplete
                  ? 'var(--success)'
                  : 'var(--border)',
              boxShadow: isActive ? '0 0 8px var(--accent)' : 'none',
              transition: 'all 300ms ease',
            }}
          />
        );
      })}
    </div>
  );
}
