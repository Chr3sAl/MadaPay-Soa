'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({ message: 'Login failed.' }));
        throw new Error(data.message || 'Login failed.');
      }

      router.replace('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f1f5f9', padding: 16 }}>
      <form
        onSubmit={onSubmit}
        style={{
          width: '100%',
          maxWidth: 360,
          background: 'white',
          borderRadius: 12,
          padding: 24,
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
          display: 'grid',
          gap: 12,
        }}
      >
        <h1 style={{ margin: 0, fontSize: 24 }}>Admin Login</h1>
        <p style={{ margin: 0, color: '#64748b', fontSize: 14 }}>Sign in to access the dashboard.</p>

        <label style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontSize: 13 }}>Email or username</span>
          <input
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
            autoComplete="username"
            style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: '10px 12px' }}
          />
        </label>

        <label style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontSize: 13 }}>Password</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            autoComplete="current-password"
            style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: '10px 12px' }}
          />
        </label>

        {error && <p style={{ margin: 0, color: '#b91c1c', fontSize: 13 }}>{error}</p>}

        <button
          type="submit"
          disabled={loading}
          style={{
            border: 0,
            borderRadius: 8,
            background: '#2563eb',
            color: 'white',
            fontWeight: 700,
            padding: '10px 12px',
            cursor: 'pointer',
          }}
        >
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
