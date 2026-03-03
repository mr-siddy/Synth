import { ReactNode } from 'react';
import StepIndicator from './StepIndicator';

interface LayoutProps {
  step: number;
  children: ReactNode;
}

export default function Layout({ step, children }: LayoutProps) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '24px 32px',
        }}
      >
        <div
          style={{
            fontFamily: 'Orbitron',
            fontSize: '1.1rem',
            color: 'var(--accent)',
            letterSpacing: '0.15em',
          }}
        >
          NANOCLAW
        </div>
        <StepIndicator current={step} total={3} />
      </header>

      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 24px 48px',
        }}
      >
        <div style={{ width: '100%', maxWidth: 520, textAlign: 'center' }}>
          {children}
        </div>
      </main>
    </div>
  );
}
