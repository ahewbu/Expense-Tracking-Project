import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Platform, Text, View, Pressable } from 'react-native';
import { File } from 'expo-file-system';
import { router, useNavigation } from 'expo-router';
import { useAudioRecorder, useAudioRecorderState, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Page, Header, Button, ErrorText, useReducedMotion } from '../components/ui';
import SuggestCategoryModal from '../components/SuggestCategoryModal';
import { submitVoice, operationContext } from '../services/offline';
import { getCachedProfile } from '../api/auth';
import { normalizeTransactionResult, errorMessage } from '../api/transactions';
import { showToast } from '../utils/toast';
import { colors, gradients, text as t } from '../theme/theme';
export default function RecordScreen() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder);
  const [phase, setPhase] = useState('permission');
  const [error, setError] = useState('');
  const [suggest, setSuggest] = useState(null);
  const ring = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  const context = useRef(null);
  const submitting = useRef(false);
  const cancelled = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const navigation = useNavigation();
  const discard = async () => {
    await recorder.stop().catch(() => {});
    if (Platform.OS !== 'web' && recorder.uri) {
      try { const file = new File(recorder.uri); if (file.exists) file.delete(); } catch { /* Очистка кэша не блокирует выход. */ }
    }
  };
  const finish = () => { submitting.current = false; phaseRef.current = 'finished'; router.back(); };
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (permission.status !== 'granted') throw new Error('Разрешите доступ к микрофону в настройках устройства');
        context.current = operationContext((await getCachedProfile()).id);
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!active) return;
        recorder.record(); setPhase('recording');
      } catch (e) { if (active) { setError(e.message); setPhase('error'); } }
    })();
    const background = AppState.addEventListener('change', (value) => {
      if (value !== 'active' && phaseRef.current === 'recording' && !submitting.current) { cancelled.current = true; discard(); setError('Запись прервана. Начните заново'); setPhase('error'); }
    });
    const beforeRemove = navigation.addListener('beforeRemove', (event) => {
      if (submitting.current || phaseRef.current === 'suggest') event.preventDefault();
      else { cancelled.current = true; discard(); }
    });
    return () => { active = false; cancelled.current = true; background.remove(); beforeRemove(); discard(); setAudioModeAsync({ allowsRecording: false }).catch(() => {}); };
  }, []);
  useEffect(() => {
    if (phase !== 'recording' || reduced) return;
    const animation = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1800, useNativeDriver: Platform.OS !== 'web' }));
    animation.start(); return () => { animation.stop(); ring.setValue(0); };
  }, [phase, reduced]);
  const send = async () => {
    if (submitting.current || cancelled.current) return;
    submitting.current = true; setPhase('processing'); setError('');
    try {
      if (phase === 'recording') await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('Запись пуста. Вернитесь и запишите ещё раз');
      const raw = await submitVoice(uri, context.current);
      if (raw.local) { showToast('info', 'Трата сохранена локально'); finish(); return; }
      const result = normalizeTransactionResult(raw);
      const isOther = result.transaction.category_name?.trim().toLocaleLowerCase('ru') === 'прочее';
      const isAIFailure = result.transaction.description?.startsWith('[Сбой');
      if (isAIFailure) showToast('warning', 'ИИ недоступен. Проверьте сумму и описание траты');
      if (isOther || result.categoryMatch !== 'exact' || isAIFailure) {
        phaseRef.current = 'suggest'; setSuggest(result); setPhase('suggest'); return;
      }
      finish();
    } catch (e) { setError(e.response ? errorMessage(e) : e.message); setPhase('error'); }
    finally { submitting.current = false; }
  };
  useEffect(() => { if (state.durationMillis >= 60000 && phase === 'recording') send(); }, [state.durationMillis]);
  const seconds = Math.floor((state.durationMillis || 0) / 1000);
  return <Page><Header title="Добавить трату" onBack={() => !submitting.current && phaseRef.current !== 'suggest' && router.back()} />
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 80 }}>
      <View style={{ width: 240, height: 240, justifyContent: 'center', alignItems: 'center' }}>
        {phase === 'recording' && !reduced && [0, .5].map((offset) => {
          const progress = Animated.modulo(Animated.add(ring, offset), 1);
          return <Animated.View key={offset} style={{ position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: colors.lavender,
            opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [.4, 0] }), transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }] }} />;
        })}
        <Pressable accessibilityRole="button" accessibilityLabel="Остановить запись и распознать" onPress={send} disabled={phase !== 'recording'}>
          <LinearGradient colors={gradients.accent} style={{ width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center' }}>
            {phase === 'processing' ? <ActivityIndicator size="large" color={colors.white} /> : <Ionicons name="mic" size={48} color={colors.white} />}
          </LinearGradient>
        </Pressable>
      </View>
      <Text style={t.h1}>{phase === 'processing' ? 'Распознаём' : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')}</Text>
      <Text style={[t.body, { marginTop: 16, textAlign: 'center' }]}>{phase === 'processing' ? 'Обрабатываем вашу запись и определяем трату' : 'Нажмите на микрофон, когда закончите'}</Text>
      <ErrorText message={error} />
      {phase === 'error' && <Button title={recorder.uri && !cancelled.current ? 'Повторить отправку' : 'Вернуться'} onPress={recorder.uri && !cancelled.current ? send : () => router.back()} style={{ alignSelf: 'stretch', marginTop: 16 }} />}
    </View>
    <SuggestCategoryModal visible={!!suggest} transaction={suggest?.transaction} suggestedName={suggest?.suggestedNewCategory ?? ''} onFinish={finish}/>
  </Page>;
}
