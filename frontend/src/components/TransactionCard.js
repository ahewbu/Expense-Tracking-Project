import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, gradients, text as t } from '../theme/theme';
import { formatTransactionDate } from '../utils/date';
import { money, useReducedMotion } from './ui';

export default function TransactionCard({ transaction: row, onConfirm, onLongPress, checkRef, cardRef }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);
  const firstTap = useRef(0);
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!row) return null;
  const pending = row.status === 'pending';
  const color = /^#[0-9a-f]{6}$/i.test(row.category_color || '') ? row.category_color : colors.lavenderDark;
  const icon = /^[a-z][a-z0-9-]*$/.test(row.category_icon || '') ? row.category_icon : 'cube-outline';
  const tap = async () => {
    if (busy) return;
    if (armed && Date.now() - firstTap.current < 1000) {
      clearTimeout(timer.current); setArmed(false); setBusy(true);
      try { await onConfirm?.(row); } finally { setBusy(false); }
    } else {
      firstTap.current = Date.now(); setArmed(true);
      clearTimeout(timer.current); timer.current = setTimeout(() => setArmed(false), 1000);
    }
  };
  return <Animated.View ref={cardRef} style={{ transform: [{ scale }], marginBottom: 8 }}>
    <Pressable accessible={false} accessibilityLabel={(row.description || 'Расход') + ', ' + money(row.amount)}
      onLongPress={() => { clearTimeout(timer.current); setArmed(false); firstTap.current = 0; onLongPress?.(row); }}
      delayLongPress={500}
      onPressIn={() => Animated.timing(scale, { toValue: .98, duration: reduced ? 0 : 150, useNativeDriver: true }).start()}
      onPressOut={() => Animated.timing(scale, { toValue: 1, duration: reduced ? 0 : 150, useNativeDriver: true }).start()}
      style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12, minHeight: 84, borderRadius: 20, backgroundColor: armed ? colors.lavenderSoft : colors.white }}>
      <View ref={checkRef} collapsable={false}>
        {pending ? <Pressable accessibilityRole="button" accessibilityLabel={armed ? 'Нажмите ещё раз для подтверждения' : 'Подтвердить расход двойным нажатием'} onPress={tap} disabled={busy}>
          <LinearGradient colors={gradients.pending} style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', transform: [{ scale: armed ? 1.08 : 1 }] }}>
            <Ionicons name={busy ? 'hourglass-outline' : 'checkmark'} size={24} color={colors.white} />
          </LinearGradient>
        </Pressable> : <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={color} /></View>}
      </View>
      <View style={{ flex: 1 }}><Text style={[t.body, { fontFamily: 'Ubuntu_500Medium' }]} numberOfLines={1}>{row.description || 'Без описания'}</Text>
        <Text style={t.caption} numberOfLines={1}>{row.category_name || 'Прочее'} · {formatTransactionDate(row.transaction_date)}</Text>
        {pending && <Text style={[t.caption, { color: colors.lavenderDark }]}>{armed ? 'Нажми ещё раз' : 'Нажми дважды для подтверждения'}</Text>}
      </View>
      <Text style={[t.amount, { maxWidth: '34%' }]}>{money(row.amount)}</Text>
    </Pressable>
  </Animated.View>;
}
