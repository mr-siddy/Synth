import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import GroupCard from '../components/GroupCard';
import ErrorBanner from '../components/ErrorBanner';
import type { Group } from '../hooks/useOnboarding';

interface PickGroupProps {
  groups: Group[];
  onGroupsFetched: (groups: Group[]) => void;
  onComplete: () => void;
  error: string | null;
  onError: (error: string | null) => void;
}

export default function PickGroup({
  groups,
  onGroupsFetched,
  onComplete,
  error,
  onError,
}: PickGroupProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(groups.length === 0);

  useEffect(() => {
    if (groups.length > 0) return;
    setLoading(true);
    fetch('/api/groups')
      .then((res) => res.json())
      .then((data) => {
        onGroupsFetched(data.groups || []);
        setLoading(false);
      })
      .catch((err) => {
        onError('Failed to fetch groups: ' + (err.message || 'unknown error'));
        setLoading(false);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = groups.filter((g) =>
    g.name.toLowerCase().includes(search.toLowerCase()),
  );

  const handleSelect = async (group: Group) => {
    setSelected(group.jid);
    setSubmitting(true);
    onError(null);
    try {
      const res = await fetch('/api/setup/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupJid: group.jid, groupName: group.name }),
      });
      const data = await res.json();
      if (data.success) {
        onComplete();
      } else {
        onError(data.error || 'Setup failed');
        setSubmitting(false);
        setSelected(null);
      }
    } catch {
      onError('Failed to complete setup');
      setSubmitting(false);
      setSelected(null);
    }
  };

  return (
    <Layout step={3}>
      <div className="screen-enter screen-active">
        <h1 style={{ fontSize: '1.8rem', marginBottom: 12 }}>
          Where should I live?
        </h1>
        <p
          style={{
            color: 'var(--text-secondary)',
            marginBottom: 24,
            lineHeight: 1.5,
          }}
        >
          Pick the WhatsApp group where your agent will respond.
        </p>

        {error && <ErrorBanner message={error} onDismiss={() => onError(null)} />}

        {loading ? (
          <p style={{ color: 'var(--text-secondary)' }}>Loading groups...</p>
        ) : (
          <>
            {groups.length > 5 && (
              <input
                type="text"
                placeholder="Search groups..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  color: 'var(--text-primary)',
                  fontSize: '0.95rem',
                  marginBottom: 16,
                  outline: 'none',
                }}
              />
            )}

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 400,
                overflowY: 'auto',
                marginBottom: 16,
              }}
            >
              {filtered.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)', padding: 16 }}>
                  No groups found. Create one on WhatsApp first.
                </p>
              ) : (
                filtered.map((group) => (
                  <GroupCard
                    key={group.jid}
                    name={group.name}
                    participantCount={group.participantCount}
                    selected={selected === group.jid}
                    onClick={() => !submitting && handleSelect(group)}
                  />
                ))
              )}
            </div>

            {submitting && (
              <p style={{ color: 'var(--accent)', fontSize: '0.9rem' }}>
                Setting up your agent...
              </p>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
