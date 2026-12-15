import { setAudioModeAsync } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '@/hooks/useAppTheme';
import * as api from '@/lib/api';
import { API_BASE_URL } from '@/lib/config';
import { buildTtsAudioUrl, cleanTtsText } from '@/lib/ttsText';
import { playVerse, type VersePlayback } from '@/lib/verseAudio';
import type { TtsVoice } from '@/lib/types';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

interface Props {
  verses: Array<{ verse: number; text: string }>;
  chapterLabel: string;
  startVerse?: number;
  onActiveVerseChange?: (verse: number | null) => void;
  onClose?: () => void;
}

export function BibleAudioPlayer({ verses, chapterLabel, startVerse, onActiveVerseChange, onClose }: Props) {
  const { colors, radius } = useAppTheme();
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [settings, setSettings] = useState({ voice: '', rate: 1 });
  const [status, setStatus] = useState<'ready' | 'loading' | 'playing' | 'paused' | 'error'>('ready');
  const [index, setIndex] = useState(0);
  const [backup, setBackup] = useState(false);
  const recording = useRef<VersePlayback | null>(null);
  const options = useRef(settings);
  const active = useRef(onActiveVerseChange);
  active.current = onActiveVerseChange;
  const selected = useRef(false);
  const playing = status === 'playing' || status === 'loading';
  const passage = JSON.stringify([chapterLabel, startVerse, verses]);

  function stop() {
    recording.current?.cancel();
    recording.current = null;
    active.current?.(null);
    setStatus('ready');
  }

  useEffect(() => {
    const initial = startVerse ? verses.findIndex(v => v.verse === startVerse) : 0;
    setIndex(Math.max(0, initial));
    setStatus('ready');
    setBackup(false);
    return () => {
      recording.current?.cancel();
      recording.current = null;
      active.current?.(null);
    };
    // Comparar el contenido evita reiniciar la voz si cambia sólo la identidad del arreglo.
  }, [passage]);

  useEffect(() => {
    let disposed = false;
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true }).catch(() => {});
    void api.getTtsVoices().then(data => {
      if (disposed || !data.available || !data.voices?.length) return;
      setVoices(data.voices);
      if (!selected.current && !recording.current) {
        options.current = { ...options.current, voice: data.voices[0].id };
        setSettings(options.current);
      }
    }).catch(() => { /* La voz local ya está lista. */ });
    return () => { disposed = true; };
  }, []);

  function playAt(position: number) {
    recording.current?.cancel();
    let text = '';
    while (position < verses.length && position >= 0) {
      text = cleanTtsText(verses[position].text);
      if (text) break;
      position++;
    }
    if (!text) { stop(); setIndex(0); return; }
    setIndex(position);
    active.current?.(verses[position].verse);
    const { voice, rate } = options.current;
    setStatus('loading');
    recording.current = playVerse({
      text, rate,
      url: voice ? buildTtsAudioUrl(API_BASE_URL, { text, voice, speed: rate }) : undefined,
      onReady: () => setStatus('playing'),
      onBackup: () => {
        options.current = { ...options.current, voice: '' };
        setSettings(options.current);
        setBackup(true);
      },
      onEnd: () => playAt(position + 1),
      onError: () => {
        setStatus('error');
        active.current?.(null);
      },
    });
  }

  function choose(change: Partial<typeof settings>) {
    selected.current = true;
    options.current = { ...options.current, ...change };
    setSettings(options.current);
    if (change.voice !== undefined) setBackup(false);
    if (playing) playAt(index);
    else if (status === 'paused') {
      recording.current?.cancel();
      recording.current = null;
    }
  }

  function toggle() {
    if (playing) {
      recording.current?.pause();
      setStatus('paused');
    } else if (status === 'paused' && recording.current) {
      setStatus('loading');
      recording.current.resume();
    } else playAt(index);
  }

  const verse = verses[index];
  const button = playing ? 'Pausar' : status === 'paused' ? 'Reanudar' : status === 'error' ? 'Reintentar' : 'Escuchar';
  const speed = settings.rate;
  return (
    <View style={[styles.wrap, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radius.xl }]}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {chapterLabel}{verse ? ' · v. ' + verse.verse : ''}
          </Text>
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, color: colors.textMuted }}>
            {status === 'error' ? 'No se pudo leer este versículo. Prueba otra voz.'
              : status === 'loading' ? 'Preparando lectura…'
              : backup ? 'Continúa con la voz del dispositivo.'
              : settings.voice ? 'Voz en línea' : 'Voz del dispositivo'}
          </Text>
        </View>
        <Pressable onPress={() => { stop(); onClose?.(); }} style={styles.close} accessibilityRole="button" accessibilityLabel="Cerrar audio">
          <Text style={{ color: colors.textMuted, fontSize: 24 }}>×</Text>
        </Pressable>
      </View>
      <View style={[styles.progress, { backgroundColor: colors.border }]}>
        <View style={{ height: '100%', width: `${verse ? 100 * (index + 1) / verses.length : 0}%`, backgroundColor: colors.primary }} />
      </View>
      <View style={styles.controls}>
        <Pressable onPress={() => choose({ rate: SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] })}
          style={[styles.speed, { borderColor: colors.border }]} accessibilityRole="button" accessibilityLabel={`Velocidad ${speed}, cambiar`}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{speed}×</Text>
        </Pressable>
        <Pressable disabled={!index} onPress={() => playAt(index - 1)}
          style={[styles.iconBtn, { opacity: index ? 1 : 0.35 }]} accessibilityRole="button" accessibilityLabel="Versículo anterior">
          <Text style={{ color: colors.text, fontSize: 24 }}>‹</Text>
        </Pressable>
        <Pressable onPress={toggle} style={[styles.playBtn, { backgroundColor: colors.primary }]} accessibilityRole="button" accessibilityLabel={button}>
          {status === 'loading' ? <ActivityIndicator color={colors.primaryForeground} /> :
            <Text style={{ color: colors.primaryForeground, fontWeight: '700' }}>{button}</Text>}
        </Pressable>
        <Pressable disabled={index + 1 >= verses.length} onPress={() => playAt(index + 1)}
          style={[styles.iconBtn, { opacity: index + 1 >= verses.length ? 0.35 : 1 }]} accessibilityRole="button" accessibilityLabel="Versículo siguiente">
          <Text style={{ color: colors.text, fontSize: 24 }}>›</Text>
        </Pressable>
      </View>
      {!!voices.length && (
        <View style={styles.voices}>
          {[...voices.map(v => ({ id: v.id, name: v.name.split(' ')[0] })), { id: '', name: 'Local' }].map(v => {
            const chosen = settings.voice === v.id;
            return (
              <Pressable key={v.id} onPress={() => choose({ voice: v.id })}
                accessibilityRole="button" accessibilityState={{ selected: chosen }} accessibilityLabel={v.id ? v.name : 'Voz del dispositivo'}
                style={[styles.voice, { borderColor: chosen ? colors.primary : colors.border, backgroundColor: chosen ? colors.primarySoft : 'transparent' }]}>
                <Text style={{ color: chosen ? colors.primary : colors.textMuted, fontWeight: '600', fontSize: 13 }}>{v.name}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, gap: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  progress: { height: 3, borderRadius: 2, overflow: 'hidden' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap' },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  playBtn: { minWidth: 100, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  speed: { minWidth: 58, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  voices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  voice: { minWidth: 54, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9, borderRadius: 12, borderWidth: 1 },
});
