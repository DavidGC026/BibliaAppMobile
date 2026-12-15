import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { useAppTheme } from '@/hooks/useAppTheme';
import { noteTemplates } from '@/lib/note-workspace';
import { repoQuickNotebook } from '@/lib/repo';
import type { Notebook } from '@/lib/types';

const icons: Record<string, SymbolViewProps['name']> = {
  tasks: { ios: 'checklist', android: 'checklist', web: 'checklist' },
  meeting: { ios: 'person.2', android: 'groups', web: 'groups' },
  class: { ios: 'graduationcap', android: 'school', web: 'school' },
  study: { ios: 'book', android: 'menu_book', web: 'menu_book' },
  journal: { ios: 'sun.max', android: 'light_mode', web: 'light_mode' },
};

export function NoteCreation({ notebooks }: { notebooks: Notebook[] }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<number>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const destination = notebooks.find(book => book.id === selected)
    ?? notebooks.find(book => book.name === 'Notas rápidas') ?? notebooks[0];

  const create = async (template?: string) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const book = destination ?? await repoQuickNotebook();
      setOpen(false);
      router.push({
        pathname: '/note/[noteId]',
        params: { noteId: 'new', notebookId: book.id, ...(template ? { template } : {}) },
      });
    } catch {
      Alert.alert('No se pudo abrir la libreta', 'Vuelve a intentarlo para crear una nota.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.row}>
        <Button label="＋ Nota rápida" style={styles.action} loading={busy} onPress={() => void create()} />
        <Button label="Plantillas" style={styles.action} variant="outline" onPress={() => setOpen(true)} />
      </View>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable accessibilityLabel="Cerrar" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: Math.max(16, insets.bottom) }]}>
            <View style={styles.row}>
              <Text style={{ flex: 1, color: colors.text, fontSize: 21, fontWeight: '800' }}>Nueva nota</Text>
              <Button variant="ghost" label="Cerrar" onPress={() => setOpen(false)} />
            </View>
            <ScrollView>
              {notebooks.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                  {notebooks.map(book => (
                    <Pressable
                      key={book.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: book.id === destination?.id }}
                      onPress={() => setSelected(book.id)}
                      style={[styles.book, { backgroundColor: book.id === destination?.id ? colors.primarySoft : colors.cardMuted }]}
                    >
                      <Text style={{ color: book.id === destination?.id ? colors.primary : colors.text, fontWeight: '700' }}>
                        {book.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              <Text style={{ color: colors.textMuted, marginVertical: 10 }}>
                Se guardará en {destination?.name ?? 'Notas rápidas'}
              </Text>
              {[{ id: '', title: 'En blanco', description: 'Empieza a escribir' }, ...noteTemplates].map(item => (
                <Pressable key={item.id} disabled={busy} onPress={() => void create(item.id)}
                  accessibilityRole="button" style={[styles.template, { borderTopColor: colors.border }]}>
                  <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
                    <SymbolView name={icons[item.id] ?? { ios: 'doc', android: 'description', web: 'description' }} size={21} tintColor={colors.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ fontWeight: '700', fontSize: 16, color: colors.text }}>{item.title}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 13 }}>{item.description}</Text>
                  </View>
                  <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={18} tintColor={colors.textMuted} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  action: { flex: 1, paddingHorizontal: 5, minHeight: 46 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.38)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  book: { borderRadius: 16, paddingVertical: 12, paddingHorizontal: 15 },
  template: { minHeight: 66, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
