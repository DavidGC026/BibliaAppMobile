import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface BackgroundDownloadsModule {
  start(): void;
  isRunning(): boolean;
  update(label: string, phase: string, current: number, total: number): void;
}

export const OFFLINE_DOWNLOAD_TASK = 'BibliaOfflineDownloads';

// Expo Go y los binarios anteriores conservan la descarga dentro de la app.
export const backgroundDownloads = Platform.OS === 'android'
  ? requireOptionalNativeModule<BackgroundDownloadsModule>('OfflineDownloads')
  : null;

export const downloadBackgroundHint = backgroundDownloads
  ? 'Las descargas continúan al bloquear la pantalla o cambiar de app. Puedes ver el avance en la notificación.'
  : 'Las descargas continúan al navegar dentro de la app. Mantén la app abierta hasta que terminen.';
