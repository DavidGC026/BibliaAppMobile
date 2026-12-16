import { isGoogleRedirect } from '../lib/googleRedirect';

// WebBrowser recibe el mismo evento y completa la sesión. Evitar que Expo Router
// apile una pantalla inexistente o guarde la respuesta en la navegación.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  return isGoogleRedirect(path) ? null : path;
}
