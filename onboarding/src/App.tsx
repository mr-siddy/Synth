import {
  BrowserRouter,
  Routes,
  Route,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { useEffect } from 'react';
import { useOnboarding } from './hooks/useOnboarding';
import GoogleSignIn from './screens/GoogleSignIn';
import ConnectWhatsApp from './screens/ConnectWhatsApp';
import PickGroup from './screens/PickGroup';
import Complete from './screens/Complete';

function OAuthCallback({
  onSuccess,
  onError,
}: {
  onSuccess: () => void;
  onError: (msg: string) => void;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const code = params.get('code');
    if (!code) {
      onError('No authorization code received');
      navigate('/');
      return;
    }

    fetch(`/api/auth/google/callback?code=${encodeURIComponent(code)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          onSuccess();
        } else {
          onError(data.error || 'OAuth failed');
        }
        navigate('/');
      })
      .catch(() => {
        onError('Failed to complete Google sign-in');
        navigate('/');
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      style={{
        color: 'var(--text-secondary)',
        textAlign: 'center',
        marginTop: '40vh',
      }}
    >
      Completing sign-in...
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

function AppRoutes() {
  const state = useOnboarding();

  return (
    <Routes>
      <Route
        path="/callback"
        element={
          <OAuthCallback
            onSuccess={state.setGoogleConnected}
            onError={state.setError}
          />
        }
      />
      <Route path="/*" element={<OnboardingFlow {...state} />} />
    </Routes>
  );
}

function OnboardingFlow(props: ReturnType<typeof useOnboarding>) {
  const {
    step,
    googleConnected,
    whatsappConnected,
    groups,
    error,
    loading,
    setGoogleConnected,
    setWhatsAppConnected,
    setGroups,
    setComplete,
    setError,
  } = props;

  if (loading) {
    return (
      <div
        style={{
          color: 'var(--text-secondary)',
          textAlign: 'center',
          marginTop: '40vh',
          fontFamily: 'Orbitron',
        }}
      >
        Loading...
      </div>
    );
  }

  switch (step) {
    case 1:
      return (
        <GoogleSignIn
          onConnected={setGoogleConnected}
          alreadyConnected={googleConnected}
          error={error}
          onError={setError}
        />
      );
    case 2:
      return (
        <ConnectWhatsApp
          onConnected={setWhatsAppConnected}
          alreadyConnected={whatsappConnected}
          error={error}
          onError={setError}
        />
      );
    case 3:
      return (
        <PickGroup
          groups={groups}
          onGroupsFetched={setGroups}
          onComplete={setComplete}
          error={error}
          onError={setError}
        />
      );
    case 'complete':
      return <Complete />;
  }
}
