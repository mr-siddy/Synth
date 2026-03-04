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

function zeroPad(n: number): string {
  return n.toString().padStart(2, '0');
}

export default function Layout({ step, children }: LayoutProps) {
  const currentStep = stepToNumber(step);
  const totalSteps = 4;

  return (
    <div style={{ minHeight: '100vh' }}>
      {/* Fixed header */}
      <header
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 100,
          background: '#FFFFFF',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            maxWidth: 480,
            margin: '0 auto',
            padding: '0 24px',
            height: 56,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          {/* Wordmark */}
          <span
            style={{
              fontWeight: 600,
              fontSize: 18,
              letterSpacing: '-0.02em',
              color: 'var(--text-primary)',
            }}
          >
            synth claw
          </span>

          {/* Step counter */}
          <span
            style={{
              fontFamily: "'Geist Mono', monospace",
              fontSize: 13,
              color: 'var(--text-secondary)',
            }}
          >
            {zeroPad(currentStep)} / {zeroPad(totalSteps)}
          </span>
        </div>
      </header>

      {/* Content area */}
      <div
        style={{
          paddingTop: 56,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            maxWidth: 480,
            width: '100%',
            padding: '48px 24px',
          }}
        >
          <StepIndicator current={currentStep} total={totalSteps} />
          {children}
        </div>
      </div>
    </div>
  );
}
