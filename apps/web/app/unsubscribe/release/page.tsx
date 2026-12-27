'use client';
import { useEffect, useState } from 'react';

// Keep the bearer token in the fragment. A scanner fetching the page cannot unsubscribe by GET.
export default function ReleaseUnsubscribe() {
  const [message, setMessage] = useState('Unsubscribing…');
  useEffect(() => {
    const token = window.location.hash.slice(1);
    const failed = 'Could not unsubscribe. Open the link in your email again.';
    if (!token) {
      setMessage(failed);
      return;
    }
    void fetch(
      `/api/notifications/unsubscribe/one-click?token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      }
    )
      .then(response =>
        setMessage(
          response.ok
            ? 'You’re unsubscribed from this artist’s email alerts.'
            : failed
        )
      )
      .catch(() => setMessage(failed));
  }, []);
  return (
    <main className='mx-auto max-w-lg px-6 py-16' role='status'>
      {message}
    </main>
  );
}
