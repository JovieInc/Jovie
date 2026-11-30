export const recoveryUnsubscribePage = (message: string, form = '') =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title><body style="font-family:system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem"><p>${message}</p>${form}</body>`;

export function recoveryUnsubscribeConfirmation(token: string): string {
  const form = `<form method="post" action="?token=${encodeURIComponent(token)}"><button type="submit">Unsubscribe</button></form>`;
  return recoveryUnsubscribePage(
    'Unsubscribe from Jovie account updates?',
    form
  );
}
