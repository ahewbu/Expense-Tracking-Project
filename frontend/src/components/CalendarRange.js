import { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Sheet, Button, IconButton, s } from './ui';
import { colors, text as t } from '../theme/theme';
export const formatDay = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
export default function CalendarRange({ visible, onClose, onApply, single = false, initialFrom, initialTo }) {
  const [month, setMonth] = useState(new Date());
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  useEffect(() => { if (visible) { setStart(initialFrom || ''); setEnd(initialTo || ''); if (initialFrom) setMonth(new Date(initialFrom + 'T12:00:00')); } }, [visible]);
  const year = month.getFullYear(), index = month.getMonth();
  const first = new Date(year, index, 1);
  const days = new Date(year, index + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const choose = (value) => {
    if (single) { setStart(value); setEnd(value); return; }
    if (!start || end || value < start) { setStart(value); setEnd(''); }
    else setEnd(value);
  };
  return <Sheet visible={visible} title={single ? 'Дата расхода' : 'Выберите период'} onClose={onClose} centered>
    <View style={[s.row, { justifyContent: 'space-between' }]}>
      <IconButton name="chevron-back" label="Предыдущий месяц" onPress={() => setMonth(new Date(year, index - 1, 1))} />
      <Pressable accessibilityRole="button" accessibilityLabel="Выбрать весь месяц" onPress={() => { if (!single) { setStart(formatDay(first)); setEnd(formatDay(new Date(year, index, days))); } }} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={t.body}>{month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</Text>
      </Pressable>
      <IconButton name="chevron-forward" label="Следующий месяц" onPress={() => setMonth(new Date(year, index + 1, 1))} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 16 }}>
      {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day) => <Text key={day} style={[t.caption, { width: '14.285%', textAlign: 'center', marginBottom: 8 }]}>{day}</Text>)}
      {Array.from({ length: offset + days }, (_, i) => {
        if (i < offset) return <View key={i} style={{ width: '14.285%' }} />;
        const day = i - offset + 1, value = formatDay(new Date(year, index, day));
        const active = value === start || value === end || (end && value > start && value < end);
        return <Pressable key={i} accessibilityLabel={value} onPress={() => choose(value)}
          style={{ width: '14.285%', minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.lavenderSoft : colors.white, borderRadius: 10 }}>
          <Text style={[t.body, active && { color: colors.lavenderDark, fontFamily: 'Ubuntu_700Bold' }]}>{day}</Text>
        </Pressable>;
      })}
    </View>
    <Text style={[t.caption, { marginBottom: 12 }]}>{start || 'Выберите начальный день'}{!single && end ? ' — ' + end : ''}</Text>
    <Button title={single ? 'Выбрать' : 'Показать'} disabled={!start || (!single && !end)} onPress={() => onApply(start, end || start)} />
  </Sheet>;
}
