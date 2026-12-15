import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Text,
  StyleSheet,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
import * as ImagePicker from 'expo-image-picker';
import * as api from '@/lib/api';

import { FontSelectorModal } from '@/components/FontSelectorModal';
import { InsertDictionaryModal } from '@/components/InsertDictionaryModal';
import { InsertVerseModal } from '@/components/InsertVerseModal';
import { NoteContent } from '@/components/NoteContent';
import {
  NoteEditorHeader,
  type NoteEditorMenuAction,
} from '@/components/notes/NoteEditorHeader';
import { NoteEditorTour } from '@/components/notes/NoteEditorTour';
import { useNetwork } from '@/context/NetworkContext';
import { useThemeColors } from '@/hooks/useThemeColors';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';
import * as repo from '@/lib/repo';
import { formatDictionaryInsertion } from '@/lib/dictionaryInsert';
import { getEditorHtml } from '@/lib/editorHtml';
import { deleteNoteFont, getDownloadedFonts, getNoteFont, saveNoteFont } from '@/lib/fontManager';
import { countNoteWords, noteTextForShare } from '@/lib/notebookCovers';
import { noteTemplates } from '@/lib/note-workspace';
import { convertMarkdownToHtml } from '@/lib/noteMarkup';
import { displayNoteTitle, type Snapshot } from '@/lib/noteWriter';
import { useNotePersistence } from '@/hooks/useNotePersistence';
import { exportNoteAsPdf, shareWordFile } from '@/lib/noteExport';
import { isNoteTourSeen, markNoteTourSeen } from '@/lib/noteTourState';
import { shareNote } from '@/lib/share';
import type { StrongEntry } from '@/lib/types';

const FAVORITE_COLORS_KEY = 'NOTE_FAVORITE_COLORS';
const DEFAULT_COLORS = [
  '#3D3835',
  '#E7E5E4',
  '#92700C',
  '#E8B84A',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#0EA5E9',
  '#8B5CF6',
  '#EC4899',
];

export default function NoteEditorScreen() {
  const colors = useThemeColors();
  const { isOnline } = useNetwork();
  const { noteId, notebookId, template } = useLocalSearchParams<{ noteId: string; notebookId?: string; template?: string }>();
  const isNew = noteId === 'new';
  const parsedNotebookId = notebookId ? Number(notebookId) : NaN;

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [preview, setPreview] = useState(false);
  const [verseModalOpen, setVerseModalOpen] = useState(false);
  const [dictionaryModalOpen, setDictionaryModalOpen] = useState(false);
  const [fontModalOpen, setFontModalOpen] = useState(false);

  // Formatting state
  const [activeFont, setActiveFont] = useState('Default');
  const [favoriteColors, setFavoriteColors] = useState<string[]>(DEFAULT_COLORS);

  // Custom font base64 mappings for offline support
  const [base64Fonts, setBase64Fonts] = useState<Record<string, string>>({});
  const [fontsLoaded, setFontsLoaded] = useState(false);

  // Tutorial de primera vez: se ofrece solo, y luego queda en el menú.
  const [tourOpen, setTourOpen] = useState(false);

  // Edge-to-edge (Expo SDK 56): la ventana no encoge con el teclado, así que
  // esta pantalla lo aparta a mano. El alto sale del inset IME del sistema, no
  // de los eventos de teclado de React Native: ver `useKeyboardInset`.
  const keyboardHeight = useKeyboardInset();

  const insets = useSafeAreaInsets();

  const webViewRef = useRef<WebView>(null);
  const screenRef = useRef<View>(null);
  const contentAreaRef = useRef<View>(null);
  const initialHtmlRef = useRef<string | null>(null);
  const prevKeyboardHeightRef = useRef(0);
  const sendToEditor = useCallback((action: Record<string, unknown>) => {
    const js = `window.handleAction&&window.handleAction(${JSON.stringify(JSON.stringify(action))});true;`;
    webViewRef.current?.injectJavaScript(js);
  }, []);

  const { initialize, handleMessage, snapshot, change, realId, read, save, remove, saveState, locked } = useNotePersistence({
    id: isNew ? null : Number(noteId),
    notebookId: parsedNotebookId,
    activeFont,
    mounted: fontsLoaded && !loading && !loadError,
    send: sendToEditor,
  });
  const { title, html: content } = snapshot;

  /**
   * Comprueba que el relleno de abajo llegó de verdad a la maqueta, y le pasa a
   * la página lo que falte.
   *
   * No vuelve a estimar dónde está el teclado —de eso ya se encarga el inset
   * IME—, sino que mide el resultado: la distancia entre el fondo del WebView y
   * el fondo de la pantalla es el relleno tal y como quedó. Si es menor que el
   * teclado, esa diferencia es lo que sigue tapado, y la propia página lo
   * descuenta con `--kb-cover`.
   *
   * Normalmente da cero. Sirve para el hueco entre que cambia el estado y se
   * maqueta, y para cualquier caso en que algo de por medio se coma el relleno.
   */
  const reportKeyboardOverlap = useCallback(() => {
    const area = contentAreaRef.current;
    const screen = screenRef.current;
    if (!area || !screen) return;
    screen.measureInWindow((_sx, screenY, _sw, screenHeight) => {
      area.measureInWindow((_x, y, _width, height) => {
        const appliedPadding = screenY + screenHeight - (y + height);
        const covered = Math.max(0, Math.round(keyboardHeight - appliedPadding));
        sendToEditor({ type: 'setKeyboardInset', value: keyboardHeight, covered });
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardHeight]);

  // Scroll caret when keyboard opens; blur editor on Android when it closes (back button).
  useEffect(() => {
    if (preview) return;
    reportKeyboardOverlap();
    // La medida solo vale una vez maquetado con el relleno nuevo.
    const again = requestAnimationFrame(reportKeyboardOverlap);
    if (
      Platform.OS === 'android' &&
      prevKeyboardHeightRef.current > 0 &&
      keyboardHeight === 0
    ) {
      sendToEditor({ type: 'blurEditor' });
    }
    prevKeyboardHeightRef.current = keyboardHeight;
    return () => cancelAnimationFrame(again);
  }, [keyboardHeight, preview, reportKeyboardOverlap]);

  // El tutorial se ofrece una vez, con la nota ya cargada para no salir encima
  // del indicador de carga.
  useEffect(() => {
    if (loading || !fontsLoaded || loadError) return;
    let alive = true;
    isNoteTourSeen().then((seen) => {
      if (alive && !seen) setTourOpen(true);
    });
    return () => {
      alive = false;
    };
  }, [loading, fontsLoaded, loadError]);

  const closeTour = () => {
    setTourOpen(false);
    void markNoteTourSeen();
  };

  // ── Load color palette favorites ──
  useEffect(() => {
    const loadFavs = async () => {
      try {
        const val = await SecureStore.getItemAsync(FAVORITE_COLORS_KEY);
        if (val) {
          setFavoriteColors(JSON.parse(val));
        } else {
          setFavoriteColors(DEFAULT_COLORS);
        }
      } catch {
        setFavoriteColors(DEFAULT_COLORS);
      }
    };
    loadFavs();
  }, []);

  const loadFontsBase64 = useCallback(async () => {
    const downloaded = await getDownloadedFonts();
    const mappings: Record<string, string> = {};
    for (const font of downloaded) {
      const fileUri = `${FileSystem.documentDirectory}fonts/${font.id}.ttf`;
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      if (fileInfo.exists) {
        const b64 = await FileSystem.readAsStringAsync(fileUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        mappings[font.id] = b64;
      }
    }
    setBase64Fonts(mappings);
    return mappings;
  }, []);

  // ── Fetch and cache base64 encoded font files for offline use ──
  useEffect(() => {
    loadFontsBase64()
      .catch((e) => console.error('Error encoding fonts:', e))
      .finally(() => setFontsLoaded(true));
  }, [loadFontsBase64]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (isNew) {
        const preset = noteTemplates.find(item => item.id === template);
        initialize({ title: preset?.title ?? '', html: preset?.html ?? '' });
        return;
      }
      const id = Number(noteId);
      if (!Number.isSafeInteger(id) || !id) throw new Error('Nota no válida.');
      const { note } = await repo.repoGetNotebookNote(id);
      const font = await getNoteFont(id).catch(() => 'Default');
      if (!active) return;
      initialize({ title: note.title, html: note.content });
      setActiveFont(font);
    };
    void load().catch(error => {
      if (active) setLoadError(error instanceof Error ? error.message : 'No se pudo cargar la nota.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isNew, noteId, template, initialize]);

  // ── Font selection handler (called from FontSelectorModal) ──
  const handleSetFont = async (fontName: string) => {
    setActiveFont(fontName);
    // Persistir de inmediato: cambiar solo la fuente no altera el HTML
    // guardado, así que no pasa por el flujo de guardado de contenido.
    if (realId != null && !Number.isNaN(realId)) {
      void saveNoteFont(realId, fontName);
    }
    try {
      const fonts = await loadFontsBase64();
      sendToEditor({ type: 'loadFonts', value: fonts });
    } catch (e) {
      console.error('Error refreshing fonts:', e);
    }
    sendToEditor({ type: 'setFont', value: fontName });
  };

  // ── Verse insertion handler ──
  const handleInsertVerse = (verseMarkdown: string) => {
    const lines = verseMarkdown.split('\n');
    let htmlContent = '';
    lines.forEach((line) => {
      if (line.startsWith('> ')) {
        const clean = line.substring(2)
          .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
          .trim();
        htmlContent += clean + '<br/>';
      }
    });
    sendToEditor({ type: 'insertVerse', value: htmlContent });
    setVerseModalOpen(false);
  };

  const handleInsertDictionary = (entry: StrongEntry) => {
    sendToEditor({ type: 'insertDictionary', value: formatDictionaryInsertion(entry) });
    setDictionaryModalOpen(false);
  };

  const handleImagePick = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permiso denegado', 'Se necesita acceso a la galería para insertar imágenes.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.80,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      let imageUrl = '';

      if (isOnline) {
        try {
          const fileName = asset.fileName ?? `note-img-${Date.now()}.jpg`;
          const mimeType = asset.mimeType ?? 'image/jpeg';
          const uploadRes = await api.uploadImage(asset.uri, fileName, mimeType);
          // URL pública absoluta: la relativa (/api/media/:id) no resuelve en el
          // WebView y además exige sesión, así que el <img> daría 403.
          if (uploadRes.filename) {
            imageUrl = api.getPublicUploadUrl(uploadRes.filename);
          }
        } catch (uploadErr) {
          console.warn('Upload failed, falling back to base64:', uploadErr);
        }
      }

      if (!imageUrl) {
        // Fallback to base64
        try {
          const b64 = await FileSystem.readAsStringAsync(asset.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          const mime = asset.mimeType ?? 'image/jpeg';
          imageUrl = `data:${mime};base64,${b64}`;
        } catch (readErr) {
          Alert.alert('Error', 'No se pudo leer la imagen local.');
          return;
        }
      }

      sendToEditor({ type: 'insertImage', value: imageUrl });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo seleccionar la imagen');
    }
  };

  const onWebViewMessage = (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (['onChange', 'getHtmlResponse', 'editorReady'].includes(data.type)) {
        handleMessage(data);
      } else if (data.type === 'saveNote') {
        void save();
      } else if (data.type === 'wordFile' && exporting) {
        setExporting(false);
        const share = () => void shareWordFile(data.title, data.base64).catch(error =>
          Alert.alert('No se pudo compartir', error instanceof Error ? error.message : 'Inténtalo de nuevo.'));
        if (data.warnings?.length) {
          Alert.alert('Documento de Word', data.warnings.join('\n'), [
            { text: 'Cancelar', style: 'cancel' }, { text: 'Compartir', onPress: share },
          ]);
        } else share();
      } else if (data.type === 'wordImported') {
        if (!title && data.title) change({ title: data.title });
        Alert.alert('Documento añadido', data.warnings?.join('\n') || 'Se agregó al final de la nota. Puedes deshacer la inserción.');
      } else if (data.type === 'wordError') {
        setExporting(false);
        Alert.alert('Documento de Word', data.message);
      } else if (data.type === 'openFontModal') {
        setFontModalOpen(true);
      } else if (data.type === 'openVerseModal') {
        setVerseModalOpen(true);
      } else if (data.type === 'openDictionaryModal') {
        setDictionaryModalOpen(true);
      } else if (data.type === 'openImagePicker') {
        void handleImagePick();
      }
    } catch (e) {
      console.error('Error parsing WebView message:', e);
    }
  };

  const withSnapshot = async (fn: (value: Snapshot) => Promise<void> | void) => {
    try {
      await fn(await read());
    } catch (error) {
      Alert.alert('No se pudo completar', error instanceof Error ? error.message : 'Inténtalo de nuevo.');
    }
  };

  const togglePreview = () => {
    if (preview) setPreview(false);
    else {
      Keyboard.dismiss();
      void withSnapshot(() => setPreview(true));
    }
  };

  const words = countNoteWords(content);
  const confirmRemove = () => {
    Alert.alert('Eliminar nota', '¿Seguro que quieres eliminar esta nota?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: () => void remove(async id => {
          await repo.repoDeleteNotebookNote(id);
          void deleteNoteFont(id);
        }),
      },
    ]);
  };

  const openTool = (value: 'search' | 'outline' | 'focus') => {
    setPreview(false);
    sendToEditor({ type: 'openTool', value });
  };

  useEffect(() => {
    if (!exporting) return;
    const timer = setTimeout(() => {
      setExporting(false);
      Alert.alert('No se pudo exportar', 'El editor tardó en responder. Inténtalo de nuevo.');
    }, 60000);
    return () => clearTimeout(timer);
  }, [exporting]);

  const menuActions: NoteEditorMenuAction[] = [
    {
      label: 'Buscar y reemplazar',
      icon: { ios: 'magnifyingglass', android: 'search', web: 'search' },
      onPress: () => openTool('search'),
    },
    {
      label: 'Índice de la nota',
      icon: { ios: 'list.bullet', android: 'list', web: 'list' },
      onPress: () => openTool('outline'),
    },
    {
      label: 'Modo concentración',
      icon: { ios: 'viewfinder', android: 'fullscreen', web: 'fullscreen' },
      onPress: () => openTool('focus'),
    },
    {
      label: 'Compartir como texto',
      icon: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
      onPress: () => void withSnapshot(value => shareNote({ title: displayNoteTitle(value), body: noteTextForShare(value.html) })),
    },
    {
      label: 'Exportar como PDF',
      icon: { ios: 'doc.richtext', android: 'picture_as_pdf', web: 'picture_as_pdf' },
      onPress: () => void withSnapshot(value =>
        exportNoteAsPdf({ title: displayNoteTitle(value), contentHtml: convertMarkdownToHtml(value.html) })),
    },
    {
      label: exporting ? 'Preparando Word…' : 'Exportar a Word (.docx)',
      icon: { ios: 'doc.text', android: 'description', web: 'description' },
      onPress: () => {
        if (exporting) return;
        setExporting(true);
        sendToEditor({ type: 'exportWord', value: title.trim() });
      },
    },
    {
      label: 'Cómo funciona el editor',
      icon: { ios: 'questionmark.circle', android: 'help_outline', web: 'help_outline' },
      onPress: () => {
        Keyboard.dismiss();
        setTourOpen(true);
      },
    },
  ];
  if (realId !== null) menuActions.push({
    label: 'Eliminar nota',
    icon: { ios: 'trash', android: 'delete', web: 'delete' },
    danger: true,
    onPress: confirmRemove,
  });

  if (loadError) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}>
      <Text style={{ color: colors.danger }}>{loadError}</Text>
    </View>;
  }

  // ── Loading guard ──
  if (loading || !fontsLoaded) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  // ── Build the initial HTML template once ──
  if (!initialHtmlRef.current) {
    initialHtmlRef.current = getEditorHtml(
      colors,
      convertMarkdownToHtml(content),
      activeFont,
      base64Fonts,
      false,
      favoriteColors,
    );
  }

  return (
    <>
      {/* La cabecera nativa se sustituye por la propia: una sola fila, y el
          cuerpo de la nota se queda con toda la pantalla. */}
      <Stack.Screen options={{ headerShown: false }} />

      <View
        ref={screenRef}
        pointerEvents={locked ? 'none' : 'auto'}
        style={{
          flex: 1,
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: keyboardHeight > 0 ? keyboardHeight : insets.bottom,
        }}
        onLayout={reportKeyboardOverlap}
      >
        <NoteEditorHeader
          title={title}
          onChangeTitle={title => change({ title })}
          onBack={() => router.back()}
          onSave={() => void save()}
          saveState={saveState}
          words={words}
          preview={preview}
          onTogglePreview={togglePreview}
          menu={menuActions}
          onSubmitTitle={() =>
            webViewRef.current?.injectJavaScript(
              "(function(){var e=document.querySelector('#editor .ProseMirror');if(e)e.focus();})();true;",
            )
          }
        />

        {/* Content Area — WebView stays mounted so edits survive preview toggle */}
        <View ref={contentAreaRef} style={styles.contentArea} onLayout={reportKeyboardOverlap}>
          <WebView
            ref={webViewRef}
            originWhitelist={['*']}
            source={{ html: initialHtmlRef.current! }}
            onMessage={onWebViewMessage}
            onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
            style={StyleSheet.absoluteFill}
            pointerEvents={preview ? 'none' : 'auto'}
            keyboardDisplayRequiresUserAction={false}
            hideKeyboardAccessoryView={true}
            scrollEnabled={false}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          />

          {preview ? (
            <View style={[styles.previewContainer, { backgroundColor: colors.background }]}>
              <View style={[styles.previewBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <NoteContent content={content || 'Sin contenido'} font={activeFont} base64Fonts={base64Fonts} />
              </View>
            </View>
          ) : null}
        </View>
      </View>

      <NoteEditorTour visible={tourOpen} onClose={closeTour} />

      <FontSelectorModal
        visible={fontModalOpen}
        onClose={() => setFontModalOpen(false)}
        currentFont={activeFont}
        onSelect={handleSetFont}
      />

      <InsertVerseModal
        visible={verseModalOpen}
        onClose={() => setVerseModalOpen(false)}
        onInsert={handleInsertVerse}
      />

      <InsertDictionaryModal
        visible={dictionaryModalOpen}
        onClose={() => setDictionaryModalOpen(false)}
        onInsert={handleInsertDictionary}
      />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  contentArea: {
    flex: 1,
    position: 'relative',
  },
  previewContainer: {
    ...StyleSheet.absoluteFill,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    flex: 1,
    marginBottom: 20,
  },
});
