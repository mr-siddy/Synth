import { ReactNode } from 'react';
import type { OnboardingState } from '../hooks/useOnboarding';
import StepIndicator from './StepIndicator';
import { zeroPad, TOTAL_STEPS } from '../utils/format';

interface LayoutProps {
  step: OnboardingState['step'];
  children: ReactNode;
}

function stepToNumber(step: OnboardingState['step']): number {
  if (step === 'complete') return TOTAL_STEPS;
  if (step === '3b') return 3;
  return step;
}

export default function Layout({ step, children }: LayoutProps) {
  const currentStep = stepToNumber(step);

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
          background: 'var(--bg)',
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
            {zeroPad(currentStep)} / {zeroPad(TOTAL_STEPS)}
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
          <StepIndicator current={currentStep} total={TOTAL_STEPS} />
          {children}
        </div>
      </div>
    </div>
  );
}
