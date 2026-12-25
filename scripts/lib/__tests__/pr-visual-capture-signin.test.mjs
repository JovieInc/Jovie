import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeChangedFiles,
  SIGNIN_CAPTURE_ROUTE,
} from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// Exact unsupported inputs from PR27119 (JOV-16119): the sign-in form and the
// signed-in entry guard render on the public sign-in page, and the redirect
// helper they share draws nothing.
const SIGNIN_FLOW_CHANGE = [
  'apps/web/components/features/auth/AuthenticatedAuthEntryGuard.test.tsx',
  'apps/web/components/features/auth/AuthenticatedAuthEntryGuard.tsx',
  'apps/web/components/features/auth/EmailCodeAuthForm.test.tsx',
  'apps/web/components/features/auth/EmailCodeAuthForm.tsx',
  'apps/web/lib/auth/same-document-redirect.test.ts',
  'apps/web/lib/auth/same-document-redirect.ts',
];

test('auth components are captured on the public sign-in page', () => {
  assert.equal(SIGNIN_CAPTURE_ROUTE, '/signin');
  const result = routeChangedFiles(SIGNIN_FLOW_CHANGE);
  assert.deepEqual(result.routes, ['/signin']);
  assert.equal(result.review_status, 'advisory');
  assert.equal(result.missingCoverage, undefined);
});

// Exact unsupported input from PR29544 (JOV-17935): the auth backdrop
// stylesheet paints the public sign-in page behind the form.
test('auth stylesheets are captured on the public sign-in page', () => {
  const result = routeChangedFiles([
    'apps/web/components/features/auth/AuthBackdrop.css',
  ]);
  assert.deepEqual(result.routes, ['/signin']);
  assert.equal(result.missingCoverage, undefined);
});

test('the shared redirect helper alone needs no screenshot', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/auth/same-document-redirect.ts']),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    }
  );
});

test('auth library neighbours keep their own routing', () => {
  // Session boundary still proves the authenticated shell, not the form.
  assert.deepEqual(routeChangedFiles(['apps/web/lib/auth/gate.ts']).routes, [
    '/app/chat',
  ]);
  // Door availability decides what the shell nav shows (JOV-17792).
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/availability/visibility.ts']).routes,
    ['/app/chat']
  );
  // A nested auth folder is not on the sign-in page by default.
  assert.deepEqual(
    routeChangedFiles(['apps/web/components/features/auth/nested/Thing.tsx'])
      .missingCoverage,
    [
      {
        file: 'apps/web/components/features/auth/nested/Thing.tsx',
        reason: 'unsupported-surface',
      },
    ]
  );
});

test('changed auth surfaces route to their actual rendered pages', () => {
  const cases = [
    ['apps/web/app/(auth)/auth/native-return/page.tsx', '/auth/native-return'],
    ['apps/web/app/(auth)/auth/ios/complete/page.tsx', '/auth/native-return'],
    [
      'apps/web/app/(auth)/identity/IdentityPageClient.tsx',
      '/identity?client_id=logyourbody-web',
    ],
    ['apps/web/app/auth-return/page.tsx', '/auth-return'],
    ['apps/web/app/mobile-auth-return/page.tsx', '/mobile-auth-return'],
    ['apps/web/lib/auth/constants.ts', '/signin'],
  ];
  for (const [file, route] of cases) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.routes, [route], file);
    assert.equal(result.missingCoverage, undefined, file);
  }
});

test('Ovie OAuth protocol files use source checks and preserve capture for UI routes', () => {
  const backend = [
    'apps/web/app/api/ovie/oauth/authorize/route.ts',
    'apps/web/app/api/ovie/oauth/revoke/route.ts',
    'apps/web/app/api/ovie/oauth/token/route.ts',
    'apps/web/lib/ovie/mcp/oauth-claims.ts',
    'apps/web/lib/ovie/mcp/oauth-grant-store.ts',
    'apps/web/lib/ovie/mcp/oauth-server.ts',
  ];
  assert.equal(routeChangedFiles(backend).shouldReview, false);
  const ui = 'apps/web/lib/ovie/mcp/ConsentDialog.tsx';
  assert.deepEqual(routeChangedFiles([...backend, ui]).missingCoverage, [
    { file: ui, reason: 'unsupported-surface' },
  ]);
});
