import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, type Page, test } from '@playwright/test';
import { checkSigninForm } from './helpers/prod-cert-signin';

const button = '<button type="button">Continue with email</button>';
const field = '<input type="email">';
const reveal = (attributes = '') => `
  ${button}
  <form></form>
  <script>
    document.querySelector('button').onclick = () => {
      const input = document.createElement('input');
      input.type = 'email';
      if ('${attributes}') input.setAttribute('${attributes}', '');
      document.querySelector('form').append(input);
    };
  </script>`;

async function fixture(page: Page, body: string, status = 200) {
  const server = createServer((request, response) => {
    if (
      request.method !== 'GET' ||
      !['/signin', '/other'].includes(request.url ?? '')
    ) {
      response.writeHead(404).end();
    } else if (status === 302 && request.url === '/signin') {
      response.writeHead(302, { location: '/other' }).end();
    } else {
      response
        .writeHead(request.url === '/other' ? 200 : status, {
          'content-type': 'text/html',
        })
        .end(body);
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing fixture port');
    await checkSigninForm(page, `http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
  }
}

test('opens the form and leaves the email blank', async ({ page }) => {
  await fixture(page, reveal());
  await expect(page.getByRole('textbox')).toHaveValue('');
});

for (const [name, body, status, reason] of [
  ['missing button', field, 200, 'Missing Continue with email button'],
  ['inert button', button, 200, 'Email field did not appear'],
  [
    'inert button beside existing field',
    button + field,
    200,
    'Email already visible',
  ],
  [
    'form never appears',
    '<button onclick="this.remove()">Continue with email</button><form hidden>' +
      field +
      '</form>',
    200,
    'Email field did not appear',
  ],
  ['disabled field', reveal('disabled'), 200, 'Email field is disabled'],
  ['read-only field', reveal('readonly'), 200, 'Email field is read-only'],
  ['redirect to a working form', reveal(), 302, 'redirect'],
  ['non-200 page', reveal(), 503, 'GET /signin: HTTP 503'],
  ['error page', reveal() + 'Application error', 200, 'error text rendered'],
] as const) {
  test(`rejects ${name}`, async ({ page }) => {
    await expect(fixture(page, body, status)).rejects.toThrow(reason);
  });
}
