import { notFound } from 'next/navigation';
import { createElement, Suspense } from 'react';
import PublicNotFound from '../not-found';

function MissingPage(): never {
  notFound();
}

// Call only after a prerenderable route has resolved a miss. Next records the
// 404 during prerender, and Suspense keeps the public page in the HTML.
export function renderPublicNotFoundResponse() {
  return createElement(
    Suspense,
    { fallback: createElement(PublicNotFound) },
    createElement(MissingPage)
  );
}
