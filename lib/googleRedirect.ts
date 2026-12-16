// Las dos direcciones que entrega el servidor al cerrar la pestaña de Google.
export const GOOGLE_REDIRECTS = {
  internal: 'bibliaapp-internal://auth/google',
  public: 'bibliaapp://auth/google',
} as const;

export function isGoogleRedirect(url: string, expected?: string): boolean {
  const target = url.split(/[?#]/, 1)[0].replace(/\/$/, '');
  if (expected) return target === expected;
  return target === GOOGLE_REDIRECTS.internal || target === GOOGLE_REDIRECTS.public;
}
