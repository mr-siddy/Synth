import { ReactNode } from 'react';
import StepIndicator from './StepIndicator';

interface LayoutProps {
  step: number | string;
  children: ReactNode;
}

function stepToNumber(step: number | string): number {
  if (step === 'complete') return 4;
  if (step === '3b') return 3;
  return typeof step === 'string' ? parseInt(step, 10) : step;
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
        <StepIndicator current={stepToNumber(step)} total={4} />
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
