import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Text, View, TouchableOpacity } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getCachedProfile } from '../api/auth';
import { getQueue, syncQueue, retryQueue } from '../services/offline';
import { subscribeChanges } from '../utils/events';
import { showToast } from '../utils/toast';
import { colors, text as t } from '../theme/theme';
const Context = createContext({ rows: [], online: true });
export const useOffline = () => useContext(Context);
export default function OfflineProvider({ children }) {
  const [rows, setRows] = useState([]);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const timer = useRef(null);
  const alive = useRef(true);
  const connected = useRef(true);
  const refresh = async (sync = false) => {
    const profile = await getCachedProfile();
    if (!profile) { if (alive.current) setRows([]); return; }
    try {
      const current = await getQueue(profile.id);
      if (alive.current) setRows(current);
      if (sync && connected.current && current.length && !running.current) {
        running.current = true; setBusy(true);
        try {
          const result = await syncQueue(profile.id);
          if (!result.remaining && result.completed) showToast('success', 'Синхронизация завершена');
          if (alive.current) setRows(await getQueue(profile.id));
          clearTimeout(timer.current);
          if (result.retryable && alive.current) timer.current = setTimeout(() => refresh(true), 30000);
        } finally { running.current = false; if (alive.current) setBusy(false); }
      }
    } catch (error) { showToast('error', error.message); }
  };
  useEffect(() => {
    alive.current = true;
    const network = NetInfo.addEventListener((state) => {
      connected.current = state.isConnected !== false && state.isInternetReachable !== false;
      if (!connected.current) clearTimeout(timer.current);
      setOnline(connected.current); refresh(connected.current);
    });
    const changes = subscribeChanges((type) => {
      if (type === 'queue' || type === 'session') refresh(!running.current);
    });
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') NetInfo.fetch().then((n) => refresh(n.isConnected !== false)); });
    return () => { alive.current = false; clearTimeout(timer.current); network(); changes(); app.remove(); };
  }, []);
  const retry = async () => { const profile = await getCachedProfile(); if (profile) { await retryQueue(profile.id); await refresh(true); } };
  return <Context.Provider value={{ rows, online, busy, retry }}>
    {(!online || rows.length > 0) && <View style={{ padding: 10, backgroundColor: colors.sand }}>
      <Text style={{ ...t.caption, color: colors.text }}>{busy ? 'Синхронизация...' : !online ? 'Офлайн-режим: траты сохраняются локально' : 'Ожидают синхронизации: ' + rows.length}</Text>
      {online && rows.length > 0 && !busy && <TouchableOpacity onPress={retry} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={t.body}>Повторить синхронизацию</Text></TouchableOpacity>}
    </View>}
    {children}
  </Context.Provider>;
}
