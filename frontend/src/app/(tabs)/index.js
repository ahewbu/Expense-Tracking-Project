import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { getMe, getCachedProfile } from '../../api/auth';
import { getTransactionPage, getInsights, getInsightsSnapshot, updateTransaction, deleteTransaction, errorMessage } from '../../api/transactions';
import { subscribeChanges } from '../../utils/events';
import { createInsightsLoader } from '../../utils/insightsLoader';
import { showToast } from '../../utils/toast';
import { colors, text as t } from '../../theme/theme';
import { Page, Header, IconButton, Button, Sheet, Confirm, ErrorText, useReducedMotion } from '../../components/ui';
import InsightCard from '../../components/InsightCard';
import InsightsModal from '../../components/InsightsModal';
import TransactionCard from '../../components/TransactionCard';
import VoiceRecordButton from '../../components/VoiceRecordButton';
import AddExpenseModal from '../../components/AddExpenseModal';
import Coachmark from '../../components/Coachmark';
import { useOffline } from '../../components/OfflineProvider';

export default function HomeScreen() {
  const [user, setUser] = useState(null), [rows, setRows] = useState([]), [insights, setInsights] = useState(null);
  const [loadingAI, setLoadingAI] = useState(false), [error, setError] = useState('');
  const [insightError, setInsightError] = useState('');
  const [adding, setAdding] = useState(false), [analysis, setAnalysis] = useState(false), [selected, setSelected] = useState(null), [deleting, setDeleting] = useState(false);
  const [training, setTraining] = useState(4);
  const [hiddenTip, setHiddenTip] = useState(false);
  useEffect(() => { setHiddenTip(false); }, [training]);
  const generation = useRef(0), profileGeneration = useRef(0), targetMic = useRef(null), targetCheck = useRef(null), targetCard = useRef(null), container = useRef(null);
  const welcome = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  const offline = useOffline();
  const loader = useRef(null);
  if (!loader.current) loader.current = createInsightsLoader({
    fetchSnapshot: () => getInsightsSnapshot(),
    fetchGenerated: (force) => getInsights(undefined, undefined, force),
    onData: setInsights, onLoading: setLoadingAI, onError: setInsightError, formatError: errorMessage,
  });
  const loadHistory = useCallback(async (withProfile = false) => {
    const current = ++generation.current;
    setError('');
    if (withProfile) {
      const profileRequest = ++profileGeneration.current;
      getMe().catch(() => getCachedProfile()).then((profile) => {
        if (profileRequest === profileGeneration.current) setUser(profile);
      }).catch(() => {});
    }
    try {
      const page = await getTransactionPage({ limit: 3 });
      if (current === generation.current) setRows(page.items);
    } catch (failure) {
      if (current === generation.current) setError(errorMessage(failure));
    }
  }, []);
  useEffect(() => {
    const unsubscribe = subscribeChanges((type) => {
      if (type !== 'session') return;
      generation.current += 1; profileGeneration.current += 1;
      loader.current.reset();
      setRows([]); setUser(null); setAnalysis(false); setError('');
    });
    return () => { unsubscribe(); generation.current += 1; profileGeneration.current += 1; loader.current.reset(false); };
  }, []);
  useFocusEffect(useCallback(() => {
    loadHistory(true);
    loader.current.snapshot();
    const unsubscribe = subscribeChanges((type) => {
      if (type === 'data') {
        loadHistory();
        loader.current.snapshot(); // local statistics + cache only, no GigaChat
      }
    });
    return () => { generation.current++; unsubscribe(); };
  }, [loadHistory]));
  const openAnalysis = () => {
    setAnalysis(true);
    loader.current.generate(false);
  };
  useEffect(() => {
    let alive = true;
    if (user?.id) AsyncStorage.getItem('onboarding-' + user.id).then((value) => { if (alive) setTraining(value ? Number(value) : 0); });
    return () => { alive = false; };
  }, [user?.id]);
  const progress = async (value) => {
    setTraining(value);
    if (user?.id) await AsyncStorage.setItem('onboarding-' + user.id, String(value));
  };
  useEffect(() => { if (training <= 1 && rows.some((r) => r.status === 'pending')) progress(2); }, [rows, training]);
  useEffect(() => {
    const animation = Animated.timing(welcome, { toValue: 1, duration: reduced ? 0 : 600, useNativeDriver: Platform.OS !== 'web' });
    animation.start(); return () => animation.stop();
  }, [reduced]);
  const confirm = async (row) => {
    try { await updateTransaction(row.id, { status: 'confirmed' }); showToast('success', 'Трата подтверждена'); if (training === 2) await progress(3); }
    catch (e) { showToast('error', errorMessage(e)); }
  };
  const remove = async () => {
    try { await deleteTransaction(selected.id); setSelected(null); setDeleting(false); showToast('success', 'Трата удалена'); }
    catch (e) { showToast('error', errorMessage(e)); }
  };
  const pendingIndex = rows.findIndex((r) => r.status === 'pending');
  const message = training === 0 ? 'Запиши первую трату, например — Кофе 300 рублей' :
    training === 2 ? 'Подтверди трату двойным тапом по галочке' :
    training === 3 ? 'При долгом нажатии на трату или категорию их можно удалять или редактировать' : '';
  return <Page><View ref={container} style={{ flex: 1 }} collapsable={false}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16, marginBottom: 20, overflow: 'hidden' }}>
        <View style={{ width: 50, height: 70, borderRadius: 12, backgroundColor: colors.lavenderDark, zIndex: 1 }} />
        <Animated.View style={{ flex: 1, opacity: welcome, transform: [{ translateX: welcome.interpolate({ inputRange: [0, 1], outputRange: [-70, 0] }) }] }}>
          <Text style={t.h2}>Привет{user?.full_name ? ', ' + user.full_name.split(' ')[0] : ''}!</Text>
          <Text style={t.caption}>{new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
        </Animated.View>
      </View>
      <InsightCard status={insights?.ai_status} patterns={insights?.patterns} loading={loadingAI} fallbackText={insightError ? 'Анализ временно недоступен. Нажмите, чтобы повторить загрузку' : undefined} onPress={openAnalysis} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Text style={[t.label, { color: colors.lavenderDark, fontSize: 14 }]}>ПОСЛЕДНИЕ РАСХОДЫ</Text>
        <IconButton name="arrow-forward" label="Все траты" onPress={() => router.push('/(tabs)/transactions')} />
      </View>
      <View style={{ minHeight: 294, paddingBottom: 25 }}>
        {rows.length ? rows.map((row, i) => <TransactionCard key={row.id} transaction={row} onConfirm={confirm} onLongPress={setSelected}
          checkRef={i === pendingIndex ? targetCheck : undefined} cardRef={i === 0 ? targetCard : undefined} />) :
          <View style={{ minHeight: 250, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="wallet-outline" size={96} color={colors.lavender} /><Text style={[t.body, { marginTop: 12 }]}>Пока расходов нет</Text>
            <Text style={[t.caption, { textAlign: 'center' }]}>Добавьте первую трату голосом или текстом</Text>
          </View>}
        {rows.length > 0 && Array.from({ length: Math.max(0, 3 - rows.length) }, (_, i) => <View key={i} style={{ minHeight: 84, borderRadius: 20, borderStyle: 'dashed', borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
          <Ionicons name="add" size={20} color={colors.border} />
        </View>)}
      </View>
      <VoiceRecordButton buttonRef={targetMic} onStart={() => training === 0 && progress(1)} />
      <Button title="Ввести текстом" onPress={() => { setAdding(true); if (training === 0) progress(1); }} style={{ marginTop: 12, alignSelf: 'center', minWidth: 200 }} />
      <ErrorText message={error} />
      {offline.rows.map((row) => <View key={row.client_operation_id} style={{ backgroundColor: colors.sand + '33', borderRadius: 20, padding: 16, marginTop: 12 }}>
        <Text style={t.body}>{row.kind === 'voice' ? 'Голосовой расход' : row.text}</Text><Text style={t.caption}>{row.error || 'Ожидает распознавания и синхронизации'}</Text>
      </View>)}
    </ScrollView>
    <AddExpenseModal visible={adding} onClose={() => setAdding(false)} />
    <InsightsModal visible={analysis} data={insights} loading={loadingAI} error={insightError} onRetry={() => loader.current.generate(true)} onClose={() => setAnalysis(false)} />
    <Sheet visible={!!selected && !deleting} title={selected?.description || 'Расход'} onClose={() => setSelected(null)} centered>
      <Button title="Редактировать" onPress={() => { const id = selected.id; setSelected(null); router.push({ pathname: '/edit-expense', params: { id } }); }} />
      <Button title="Удалить" danger onPress={() => setDeleting(true)} style={{ marginTop: 12 }} />
    </Sheet>
    <Confirm visible={deleting} title="Удалить трату?" message={selected?.description || ''} onCancel={() => setDeleting(false)} onConfirm={remove} confirmTitle="Удалить" />
    {Boolean(message) && !hiddenTip && <Coachmark target={training === 0 ? targetMic : training === 2 ? targetCheck : targetCard} container={container} message={message} onDismiss={() => training === 2 ? setHiddenTip(true) : progress(training === 0 ? 1 : 4)} />}
  </View></Page>;
}
