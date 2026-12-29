let incoming: { path: string; token: string } | undefined;

export function installFanLinkCapture() {
  if (typeof window === 'undefined') return;
  captureFanLink();
  window.addEventListener('popstate', captureFanLink, true);
}

function captureFanLink() {
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith('#confirm-updates=')) return;
  incoming = { path: pathname, token: hash.slice('#confirm-updates='.length) };
  History.prototype.replaceState.call(
    window.history,
    window.history.state,
    '',
    pathname + search
  );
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
