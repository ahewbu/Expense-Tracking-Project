import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { getMe, getCachedProfile, getToken } from '../../api/auth';
import { getTransactionPage, getInsights, getInsightsSnapshot, updateTransaction, deleteTransaction, errorMessage } from '../../api/transactions';
import { subscribeChanges } from '../../utils/events';
import { createInsightsLoader } from '../../utils/insightsLoader';
import { showToast } from '../../utils/toast';
import { colors, radii, shadows, text as t } from '../../theme/theme';
import { Page, IconButton, Button, Sheet, Confirm, useReducedMotion } from '../../components/ui';
import InsightCard from '../../components/InsightCard';
import InsightsModal from '../../components/InsightsModal';
import TransactionCard from '../../components/TransactionCard';
import VoiceRecordButton from '../../components/VoiceRecordButton';
import AddExpenseModal from '../../components/AddExpenseModal';
import Coachmark from '../../components/Coachmark';
import { useOffline } from '../../components/OfflineProvider';
import { Image } from 'expo-image';

// ─── НАСТРОЙКИ КНОПКИ «ВВЕСТИ ТЕКСТОМ» ─────────────────────────────
const TEXT_BUTTON_WIDTH = '48%';
const TEXT_BUTTON_HEIGHT = 40;
// ───────────────────────────────────────────────────────────────────

export default function HomeScreen() {
  const [user, setUser] = useState(null), [rows, setRows] = useState([]), [insights, setInsights] = useState(null);
  const [loadingAI, setLoadingAI] = useState(false), [error, setError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [insightError, setInsightError] = useState('');
  const [adding, setAdding] = useState(false), [analysis, setAnalysis] = useState(false), [selected, setSelected] = useState(null), [deleting, setDeleting] = useState(false);
  const [showOfflineSheet, setShowOfflineSheet] = useState(false);
  const [historyHeight, setHistoryHeight] = useState(0);
  const [training, setTraining] = useState(4);
  const [hiddenTip, setHiddenTip] = useState(false);
  useEffect(() => { setHiddenTip(false); }, [training]);
  const generation = useRef(0), profileGeneration = useRef(0), targetMic = useRef(null), targetCheck = useRef(null), targetCard = useRef(null), container = useRef(null);
  const hasFocused = useRef(false);
  const welcome = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  const offline = useOffline();
  const queueTitle = !offline.online ? 'Нет подключения' : 'Траты в очереди';
  const queueStatus = !offline.online
    ? 'Траты сохраняются на телефоне. Мы попробуем отправить их, когда появится интернет.'
    : offline.busy
      ? 'Отправляем сохранённые траты…'
      : offline.rows.length
        ? 'Эти траты ещё не отправлены. Можно повторить синхронизацию.'
        : 'В очереди нет трат.';
  const wasOnline = useRef(offline.online);
  const { height, fontScale } = useWindowDimensions();
  const tight = height < 700 || fontScale > 1.25;
  const rowHeight = Math.ceil(10 + Math.max(48, 42 * fontScale));
  const loader = useRef(null);
  if (!loader.current) loader.current = createInsightsLoader({
    fetchSnapshot: () => getInsightsSnapshot(),
    fetchGenerated: (force) => getInsights(undefined, undefined, force),
    onData: setInsights, onLoading: setLoadingAI, onError: setInsightError, formatError: errorMessage,
  });
  const loadHistory = useCallback(async (withProfile = false) => {
    const current = ++generation.current;
    setError('');
    setLoadingHistory(true);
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
    } finally {
      if (current === generation.current) setLoadingHistory(false);
    }
  }, []);
  const refreshHome = useCallback(() => {
    loadHistory(true);
    loader.current.snapshot();
  }, [loadHistory]);
  useEffect(() => {
    const unsubscribe = subscribeChanges((type) => {
      if (type === 'session') {
        const sessionRequest = ++generation.current;
        profileGeneration.current += 1;
        loader.current.reset();
        setRows([]);
        setUser(null);
        setAnalysis(false);
        setShowOfflineSheet(false);
        getToken().then((token) => {
          if (token && generation.current === sessionRequest) refreshHome();
        }).catch(() => {});
      } else if (type === 'data') {
        loadHistory();
        loader.current.snapshot();
      }
    });
    refreshHome();
    return () => { unsubscribe(); generation.current += 1; profileGeneration.current += 1; loader.current.reset(false); };
  }, [loadHistory, refreshHome]);
  useFocusEffect(useCallback(() => {
    if (hasFocused.current) refreshHome();
    hasFocused.current = true;
  }, [refreshHome]));
  useEffect(() => {
    if (offline.online && !wasOnline.current) refreshHome();
    wasOnline.current = offline.online;
  }, [offline.online, refreshHome]);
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
  const visibleRows = rows.slice(0, Math.min(3, Math.floor(historyHeight / rowHeight)));
  const pendingIndex = visibleRows.findIndex((r) => r.status === 'pending');
  const message = training === 0 ? 'Запиши первую трату, например — Кофе 300 рублей' :
    training === 2 ? 'Подтверди трату двойным тапом по галочке' :
    training === 3 ? 'При долгом нажатии на трату или категорию их можно удалять или редактировать' : '';
  return <Page style={styles.page}><View ref={container} style={styles.screen} collapsable={false}>
    <View style={styles.greeting}>
      <Pressable onPress={() => router.navigate('/(tabs)/profile')} style={styles.avatar}
        accessibilityRole="button" accessibilityLabel="Профиль">
        <Image
          source={require('../../../assets/images/finly.png')}
          style={styles.avatarImage}
          contentFit="cover"
          transition={150}
        />
      </Pressable>
      <View style={{ flex: 1, transform: [{ translateY: 6 }] }}>
        <Animated.View style={{ flex: 1, opacity: welcome }}>
          <Text style={t.h2} numberOfLines={1}>Привет{user?.full_name ? ', ' + user.full_name.split(' ')[0] : ''}!</Text>
          <Text style={t.caption} numberOfLines={1}>
            {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>
        </Animated.View>
      </View>
      {(!offline.online || offline.busy || offline.rows.length > 0) && (
        <Pressable onPress={() => setShowOfflineSheet(true)} style={styles.queueButton}
          accessibilityRole="button" accessibilityLabel={offline.online && offline.busy ? 'Синхронизация трат' : queueTitle}>
          {offline.online && offline.busy
            ? <ActivityIndicator size="small" color={colors.lavenderDark} />
            : <Ionicons name="alert-circle-outline" size={24} color={offline.online ? '#9A4D12' : '#9A6812'} />}
        </Pressable>
      )}
    </View>
    <InsightCard compact={tight} status={insights?.ai_status} patterns={insights?.patterns} loading={loadingAI}
      fallbackText={insightError ? 'Анализ временно недоступен. Нажмите, чтобы повторить загрузку' : undefined} onPress={openAnalysis} />
    <View style={[styles.history, { maxHeight: 3 * rowHeight + 54 }]}>
      <View style={styles.historyHeader}>
        <Text style={styles.historyTitle} numberOfLines={1}>Последние траты</Text>
        <IconButton name="chevron-forward" label="Все траты" onPress={() => router.push('/(tabs)/transactions')} />
      </View>
      <View testID="recent-expenses-list" style={styles.historyList} onLayout={({ nativeEvent }) => setHistoryHeight(nativeEvent.layout.height)}>
        {visibleRows.map((row, i) => <TransactionCard key={row.id} transaction={row} compactHeight={rowHeight}
          onConfirm={confirm} onLongPress={setSelected}
          checkRef={i === pendingIndex ? targetCheck : undefined} cardRef={i === 0 ? targetCard : undefined} />)}
        {!rows.length && (error ? (
          <Pressable onPress={() => loadHistory()} accessibilityRole="button" accessibilityLabel={error + '. Повторить загрузку'}
            style={styles.historyMessage}>
            <Text style={t.caption} numberOfLines={1}>{error}</Text>
            <Text style={styles.retry} numberOfLines={1}>Повторить</Text>
          </Pressable>
        ) : <Text style={styles.historyMessage} numberOfLines={1}>{loadingHistory ? 'Загрузка трат…' : 'Пока расходов нет'}</Text>)}
      </View>
    </View>
    <View style={styles.actions}>
      <VoiceRecordButton buttonRef={targetMic} onStart={() => training === 0 && progress(1)} />
      <Button title="Ввести текстом" onPress={() => { setAdding(true); if (training === 0) progress(1); }}
        style={{ width: TEXT_BUTTON_WIDTH }}
        buttonStyle={{ height: TEXT_BUTTON_HEIGHT, minHeight: TEXT_BUTTON_HEIGHT, paddingVertical: 0 }} />
    </View>
    <Sheet visible={showOfflineSheet} title={queueTitle} onClose={() => setShowOfflineSheet(false)} centered>
      <Text style={[t.body, { marginBottom: 16 }]}>{queueStatus}</Text>
      {offline.rows.length > 0 && (
        <>
          <Text style={[t.h2, { marginBottom: 12, fontSize: 16 }]}>Траты в очереди — {offline.rows.length}</Text>
          {offline.rows.map((row) => <View key={row.client_operation_id} style={styles.queueRow}>
            <Text style={t.body}>{row.kind === 'voice' ? 'Голосовой расход' : row.text}</Text>
            <Text style={t.caption}>{row.error || 'Ожидает синхронизации'}</Text>
          </View>)}
        </>
      )}
      {offline.online && offline.rows.length > 0 && !offline.busy && (
        <Button title="Повторить синхронизацию" onPress={async () => {
          try { await offline.retry(); }
          catch (failure) { showToast('error', errorMessage(failure)); }
        }} style={{ marginTop: 16 }} />
      )}
    </Sheet>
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

const styles = StyleSheet.create({
  page: { maxWidth: 460, paddingHorizontal: 15 },
  screen: { flex: 1, gap: 10, paddingTop: 6, paddingBottom: 10 },
  greeting: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 53, height: 53, borderRadius: radii.button, overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  history: { ...shadows.card, flex: 1, backgroundColor: colors.white, borderRadius: radii.card, paddingHorizontal: 10, paddingBottom: 4 },
  historyHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: 6 },
  historyTitle: { ...t.body, flex: 1, fontFamily: 'Ubuntu_700Bold', color: colors.lavenderDark },
  historyList: { flex: 1, overflow: 'hidden' },
  historyMessage: { ...t.caption, alignSelf: 'stretch', textAlign: 'center', alignItems: 'center', justifyContent: 'center', padding: 6, minHeight: 44 },
  retry: { ...t.caption, color: colors.lavenderDark },
  actions: { alignItems: 'center', gap: 6, marginTop: 'auto' },
  queueButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  queueRow: { backgroundColor: colors.sand + '33', borderRadius: radii.card, padding: 12, marginBottom: 8 },
});