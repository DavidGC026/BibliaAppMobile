import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '@/hooks/useAppTheme';
import { noteExcerpt, type NotePreview } from '@/lib/noteLibrary';

export function NotePreviewRow({ note, search }: { note: NotePreview; search: string }) {
  const { colors } = useAppTheme();
  const { done, total } = note.tasks;
  const excerpt = noteExcerpt(note, search);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/note/${note.id}`)}
      style={({ pressed }) => [styles.card, {
        backgroundColor: pressed ? colors.cardMuted : colors.card, borderColor: colors.border,
      }]}
    >
      <View style={styles.row}>
        {note.pinned && <SymbolView name={{ ios: 'pin.fill', android: 'push_pin', web: 'push_pin' }} size={16} tintColor={colors.primary} />}
        <Text numberOfLines={2} style={[styles.title, { color: colors.text }]}>{note.title || 'Sin título'}</Text>
        <Text style={[styles.meta, { color: colors.textMuted }]}>
          {new Date(note.updatedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
        </Text>
      </View>
      {excerpt ? <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{excerpt}</Text> : null}
      <View style={styles.row}>
        <SymbolView name={{ ios: 'book.closed', android: 'book', web: 'book' }} tintColor={colors.primary} size={14} />
        <Text numberOfLines={1} style={[styles.meta, { color: colors.primary, flex: 1 }]}>{note.notebookName}</Text>
        {total > 0 ? (
          <>
            <View style={[styles.track, { backgroundColor: colors.border }]}>
              <View style={{ height: 4, width: `${100 * done / total}%`, backgroundColor: colors.primary }} />
            </View>
            <Text style={[styles.meta, { color: colors.textMuted }]}>{done}/{total} tareas</Text>
          </>
        ) : <Text style={[styles.meta, { color: colors.textMuted }]}>{note.words} {note.words === 1 ? 'palabra' : 'palabras'}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 8, borderRadius: 16, borderWidth: 1, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { flex: 1, fontSize: 17, fontWeight: '700' },
  meta: { fontSize: 12, fontWeight: '600' },
  track: { width: 52, height: 4, borderRadius: 4, overflow: 'hidden' },
});
