// Auth is a cookie-based session (set httpOnly by the backend) — no token to attach here.
export function apiFetch(url, options = {}) {
  return fetch(url, { credentials: 'same-origin', ...options });
}
