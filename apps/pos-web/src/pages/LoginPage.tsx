import * as React from 'react';
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from '@nexora/ui';
import { apiFetch, ApiError } from '../lib/api';
import { useSession } from '../context/SessionContext';

export function LoginPage(): React.JSX.Element {
  const { refreshSession, networkOffline } = useSession();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [mfaCode, setMfaCode] = React.useState('');
  const [requireMfaInput, setRequireMfaInput] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
        }),
      });
      await refreshSession();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MFA_CODE_REQUIRED') {
          setRequireMfaInput(true);
        }
        setError(err.message);
      } else {
        setError('Sign-in failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-5 text-center">
          <div className="text-lg font-bold tracking-tight text-white">NEXORA CLOUD POS</div>
          <div className="text-xs text-slate-400">Nexora Digital Solutions — Sri Lanka</div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Workspace Sign In</CardTitle>
          </CardHeader>
          <CardContent>
            {networkOffline ? (
              <Alert tone="danger" title="Cloud Server Unreachable" className="mb-3">
                Cannot connect to the Nexora API server. Verify connectivity before signing in.
              </Alert>
            ) : null}

            {error ? (
              <Alert tone="danger" className="mb-3">
                {error}
              </Alert>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div>
                <Label htmlFor="email" required>
                  Work Email
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div>
                <Label htmlFor="password" required>
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {requireMfaInput ? (
                <div>
                  <Label htmlFor="mfaCode" required>
                    Authenticator 6-Digit Code
                  </Label>
                  <Input
                    id="mfaCode"
                    inputMode="numeric"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000000"
                    required
                  />
                </div>
              ) : null}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Authenticating...' : 'Sign In'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
