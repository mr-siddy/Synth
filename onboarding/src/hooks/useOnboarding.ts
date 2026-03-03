import { useState, useEffect, useCallback } from 'react';

export interface Group {
  jid: string;
  name: string;
  participantCount: number;
}

export interface OnboardingState {
  step: 1 | 2 | 3 | 'complete';
  googleConnected: boolean;
  whatsappConnected: boolean;
  groups: Group[];
  error: string | null;
  loading: boolean;
}

export function useOnboarding() {
  const [state, setState] = useState<OnboardingState>({
    step: 1,
    googleConnected: false,
    whatsappConnected: false,
    groups: [],
    error: null,
    loading: true,
  });

  // Check auth status on mount to resume interrupted onboarding
  useEffect(() => {
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        let step: OnboardingState['step'] = 1;
        if (data.google && data.whatsapp) step = 3;
        else if (data.google) step = 2;

        setState((s) => ({
          ...s,
          step,
          googleConnected: !!data.google,
          whatsappConnected: !!data.whatsapp,
          loading: false,
        }));
      })
      .catch(() => {
        setState((s) => ({ ...s, loading: false }));
      });
  }, []);

  const setGoogleConnected = useCallback(() => {
    setState((s) => ({ ...s, googleConnected: true, step: 2, error: null }));
  }, []);

  const setWhatsAppConnected = useCallback(() => {
    setState((s) => ({ ...s, whatsappConnected: true, step: 3, error: null }));
  }, []);

  const setGroups = useCallback((groups: Group[]) => {
    setState((s) => ({ ...s, groups }));
  }, []);

  const setComplete = useCallback(() => {
    setState((s) => ({ ...s, step: 'complete' }));
  }, []);

  const setError = useCallback((error: string | null) => {
    setState((s) => ({ ...s, error }));
  }, []);

  return {
    ...state,
    setGoogleConnected,
    setWhatsAppConnected,
    setGroups,
    setComplete,
    setError,
  };
}
