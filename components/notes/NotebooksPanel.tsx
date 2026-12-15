import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';

import { BookCover } from '@/components/BookCover';
import { NotebookConfigModal } from '@/components/NotebookConfigModal';
import { Button } from '@/components/ui/Button';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useContentPadding } from '@/hooks/useContentPadding';
import * as repo from '@/lib/repo';
import { NoteCreation } from './NoteCreation';
import { NotePreviewRow } from './NotePreviewRow';
import { filterNotes, type NoteFilter, type NotePreview } from '@/lib/noteLibrary';
import { normalizeSearch } from '@/lib/note-workspace';
import type { Notebook } from '@/lib/types';

type LibraryTab = NoteFilter | 'books';
type LibraryRow = { note: NotePreview } | { books: Notebook[] };
const libraryTabs: [LibraryTab, string][] = [
  ['all', 'Recientes'], ['books', 'Libretas'], ['pinned', 'Fijadas'], ['pending', 'Pendientes'],
];

type NotebookSummary = {
  noteCount: number;
  wordCount: number;
  updatedAt: string | null;
};

function formatNotebookDate(iso: string | null) {
  if (!iso) return 'Sin notas todavía';
  try {
    return new Date(iso).toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return iso;
  }
}

export function NotebooksPanel() {
  const { colors, radius, shadow } = useAppTheme();
  const contentPadding = useContentPadding();
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [notes, setNotes] = useState<NotePreview[]>([]);
  const [tab, setTab] = useState<LibraryTab>('all');
  const request = useRef(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [editingNotebook, setEditingNotebook] = useState<Notebook | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async (cachedFirst = false) => {
    const current = ++request.current;
    const update = async (cached: boolean) => {
      const data = await repo.repoNoteLibrary(cached);
      if (request.current !== current || (cached && !data.notebooks.length)) return;
      setNotebooks(data.notebooks);
      setNotes(data.notes);
      setLoading(false);
    };
    setError(null);
    try {
      if (cachedFirst) await update(true);
      if (current === request.current) await update(false);
    } catch (err) {
      if (current === request.current) setError(err instanceof Error ? err.message : 'Error al cargar las notas');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load(true);
    return () => { request.current++; };
  }, [load]));

  const openCreate = () => {
    setModalMode('create');
    setEditingNotebook(null);
    setModalOpen(true);
  };

  const openEdit = (notebook: Notebook) => {
    setModalMode('edit');
    setEditingNotebook(notebook);
    setModalOpen(true);
  };

  const confirmDelete = (notebook: Notebook) => {
    Alert.alert('Eliminar libreta', `¿Eliminar "${notebook.name}" y todas sus notas?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          try {
            await repo.repoDeleteNotebook(notebook.id);
            await load();
          } catch {
            Alert.alert('Error', 'No se pudo eliminar la libreta.');
          }
        },
      },
    ]);
  };

  const saveNotebook = async (name: string, coverImage: string) => {
    setSaving(true);
    try {
      if (modalMode === 'create') {
        await repo.repoCreateNotebook(name, coverImage);
        setSearch('');
        setTab('books');
      } else if (editingNotebook) {
        await repo.repoUpdateNotebook(editingNotebook.id, name, coverImage);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const summaries = useMemo(() => {
    const result: Record<number, NotebookSummary> = {};
    for (const note of notes) {
      const summary = result[note.notebookId] ??= { noteCount: 0, wordCount: 0, updatedAt: note.updatedAt };
      summary.noteCount++;
      summary.wordCount += note.words;
    }
    return result;
  }, [notes]);

  const rows = useMemo<LibraryRow[]>(() => {
    if (tab !== 'books') return filterNotes(notes, search, tab).map(note => ({ note }));
    const term = normalizeSearch(search);
    const books = notebooks.filter(book => normalizeSearch(book.name).includes(term)).sort((a, b) => {
      const aTime = summaries[a.id]?.updatedAt ?? a.createdAt;
      const bTime = summaries[b.id]?.updatedAt ?? b.createdAt;
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    });
    const pairs: LibraryRow[] = [];
    for (let i = 0; i < books.length; i += 2) pairs.push({ books: books.slice(i, i + 2) });
    return pairs;
  }, [notebooks, notes, search, summaries, tab]);

  return (
    <>
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={[styles.list, { paddingBottom: contentPadding }]}
        data={rows}
        keyboardShouldPersistTaps="handled"
        keyExtractor={item => 'note' in item ? 'n' + item.note.id : 'b' + item.books[0].id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <NoteCreation notebooks={notebooks} />
            <View style={[styles.searchWrap, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.lg }]}>
              <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} tintColor={colors.textMuted} size={16} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder={tab === 'books' ? 'Buscar libreta' : 'Buscar en todas las libretas'}
                returnKeyType="search"
                placeholderTextColor={colors.textMuted}
                value={search}
                onChangeText={setSearch}
              />
              {search ? (
                <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="Borrar búsqueda">
                  <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} tintColor={colors.textMuted} size={19} />
                </Pressable>
              ) : null}
            </View>
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {libraryTabs.map(([key, label]) => (
                <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
                  onPress={() => setTab(key)}
                  style={[styles.tab, { backgroundColor: tab === key ? colors.primarySoft : colors.cardMuted }]}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: tab === key ? colors.primary : colors.textMuted }}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={styles.statsRow}>
              <Text style={{ flex: 1, fontSize: 12, color: colors.textMuted }}>
                {tab === 'books'
                  ? notebooks.length + ' libretas · ' + notes.length + ' notas'
                  : rows.length + (rows.length === 1 ? ' nota' : ' notas') + (tab === 'pending' ? ' con tareas pendientes' : '')}
              </Text>
              <Pressable onPress={openCreate} hitSlop={10} accessibilityRole="button">
                <Text style={{ fontWeight: '700', color: colors.primary }}>＋ Nueva libreta</Text>
              </Pressable>
            </View>
            {error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 48 }} />
          ) : (
            <View style={styles.empty}>
              <SymbolView name={{ ios: 'book.closed.fill', android: 'book', web: 'book' }} tintColor={colors.primary} size={32} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {search ? 'Sin coincidencias' : tab === 'pinned' ? 'Sin notas fijadas' : tab === 'pending' ? 'Todo al día' : 'Empieza una nota'}
              </Text>
              <Text style={{ color: colors.textMuted, textAlign: 'center', fontSize: 14 }}>
                {search ? 'Prueba con otro término o cambia de filtro.' :
                  tab === 'pinned' ? 'Usa la chincheta en una libreta para fijar una nota.' :
                  tab === 'pending' ? 'Aquí aparecerán tus notas con tareas por completar.' :
                  'Toca Nota rápida o elige una plantilla para empezar.'}
              </Text>
              {tab !== 'all' ? <Button label="Ver todas las notas" variant="outline" onPress={() => setTab('all')} /> : null}
            </View>
          )
        }
        renderItem={({ item: row }) => {
          if ('note' in row) return <NotePreviewRow note={row.note} search={search} />;
          return <View style={styles.gridRow}>{row.books.map(item => {
          const summary = summaries[item.id] ?? { noteCount: 0, wordCount: 0, updatedAt: null };
          return (
            <Pressable
              key={item.id}
              style={[styles.notebookCard, shadow.sm, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.xl }]}
              onPress={() => router.push(`/notebook/${item.id}`)}
            >
              <View style={styles.cardActions}>
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    openEdit(item);
                  }}
                  hitSlop={6}
                  style={[styles.actionBtn, { backgroundColor: colors.cardMuted, borderColor: colors.border }]}
                >
                  <SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={colors.textMuted} size={14} />
                </Pressable>
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    confirmDelete(item);
                  }}
                  hitSlop={6}
                  style={[styles.actionBtn, { backgroundColor: colors.cardMuted, borderColor: colors.border }]}
                >
                  <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.danger} size={14} />
                </Pressable>
              </View>

              <BookCover title={item.name} coverImage={item.coverImage} width={112} height={152} />

              <View style={styles.notebookInfo}>
                <Text style={[styles.notebookTitle, { color: colors.text }]} numberOfLines={2}>
                  {item.name}
                </Text>
                <View style={[styles.notebookMetaPill, { backgroundColor: colors.cardMuted, borderColor: colors.border }]}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                    {summary.noteCount} {summary.noteCount === 1 ? 'nota' : 'notas'} · {formatNotebookDate(summary.updatedAt)}
                  </Text>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', textAlign: 'center' }} numberOfLines={1}>
                  {summary.wordCount} palabras
                </Text>
              </View>
            </Pressable>
          );
          })}</View>;
        }}
      />

      <NotebookConfigModal
        visible={modalOpen}
        mode={modalMode}
        initialName={editingNotebook?.name ?? ''}
        initialCover={editingNotebook?.coverImage ?? 'grad-purple'}
        saving={saving}
        onClose={() => setModalOpen(false)}
        onSave={saveNotebook}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, flexGrow: 1 },
  header: { gap: 12, marginBottom: 16 },
  statsRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  tab: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  searchInput: { flex: 1, fontSize: 14, padding: 0 },
  gridRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  notebookCard: {
    width: '48%',
    borderWidth: 1,
    padding: 12,
    minHeight: 258,
    alignItems: 'center',
    gap: 10,
  },
  notebookInfo: { alignItems: 'center', gap: 6, minWidth: 0, width: '100%' },
  notebookTitle: { fontSize: 13, fontWeight: '800', textAlign: 'center', lineHeight: 17, minHeight: 34 },
  notebookMetaPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, maxWidth: '100%' },
  cardActions: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 2,
    flexDirection: 'row',
    gap: 5,
  },
  actionBtn: { width: 30, height: 30, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 12, marginTop: 48, paddingHorizontal: 16 },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
});
