let incoming: { path: string; token: string } | undefined;

export function captureFanLink() {
  if (typeof window === 'undefined') return;
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith('#confirm-updates=')) return;
  incoming = { path: pathname, token: hash.slice('#confirm-updates='.length) };
  window.history.replaceState(window.history.state, '', pathname + search);
}

export function currentFanLink() {
  captureFanLink();
  return incoming?.path === window.location.pathname
    ? incoming.token
    : undefined;
}

export function forgetFanLink() {
  incoming = undefined;
}
