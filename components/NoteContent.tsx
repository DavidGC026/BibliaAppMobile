import { useMemo } from 'react';
import { Alert, Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { useThemeColors } from '@/hooks/useThemeColors';
import { getEditorHtml } from '@/lib/editorHtml';
import { convertMarkdownToHtml } from '@/lib/noteMarkup';

interface NoteContentProps {
  content: string;
  font: string;
  base64Fonts: Record<string, string>;
}

/** Una sola zona de desplazamiento, aun en informes de miles de párrafos. */
export function NoteContent({ content, font, base64Fonts }: NoteContentProps) {
  const colors = useThemeColors();
  const source = useMemo(() => ({
    html: getEditorHtml(colors, convertMarkdownToHtml(content), font, base64Fonts, true),
  }), [colors, content, font, base64Fonts]);

  return (
    <WebView
      originWhitelist={['*']}
      source={source}
      onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
      onMessage={event => {
        const href = event.nativeEvent.data;
        if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) {
          void Linking.openURL(href).catch(() => Alert.alert('No se pudo abrir el enlace.'));
        }
      }}
      scrollEnabled={false}
      nestedScrollEnabled
      style={styles.webview}
    />
  );
}

const styles = StyleSheet.create({
  webview: { flex: 1, backgroundColor: 'transparent', opacity: 0.99 },
});
