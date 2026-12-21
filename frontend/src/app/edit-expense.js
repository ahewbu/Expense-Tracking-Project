import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../theme/categoryIcon';
import { getTransaction, getCategories, updateTransaction, errorMessage } from '../api/transactions';
import { Page, Header, Button, Field, Sheet, ErrorText, s } from '../components/ui';
import CalendarRange, { formatDay } from '../components/CalendarRange';
import { showToast } from '../utils/toast';
import { colors, text as t } from '../theme/theme';
export default function EditExpenseScreen() {
  const { id } = useLocalSearchParams();
  const [row, setRow] = useState(null), [categories, setCategories] = useState([]);
  const [amount, setAmount] = useState(''), [description, setDescription] = useState(''), [category, setCategory] = useState(''), [date, setDate] = useState('');
  const [picker, setPicker] = useState(false), [calendar, setCalendar] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([getTransaction(id), getCategories()]).then(([expense, list]) => {
      if (!alive) return;
      setRow(expense); setCategories(list); setAmount(String(expense.amount)); setDescription(expense.description || '');
      setCategory(expense.category_id); setDate(formatDay(new Date(expense.transaction_date)));
    }).catch((e) => setError(errorMessage(e)));
    return () => { alive = false; };
  }, [id]);
  const save = async () => {
    const value = amount.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 1000000 || !category || !date) { setError('Проверьте сумму, категорию и дату'); return; }
    setBusy(true); setError('');
    try {
      const changedDate = new Date(row.transaction_date);
      if (date !== formatDay(changedDate)) {
        const [year, month, day] = date.split('-').map(Number);
        changedDate.setFullYear(year, month - 1, day);
      }
      await updateTransaction(id, { amount: value, description, category_id: category, transaction_date: changedDate.toISOString() });
      showToast('success', 'Трата обновлена'); router.back();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  if (!row) return <Page><Header title="Редактировать" onBack={() => router.back()} /><ActivityIndicator color={colors.lavenderDark} accessibilityLabel="Загрузка расхода" /><ErrorText message={error} /></Page>;
  const chosen = categories.find((c) => c.id === category);
  return <Page scroll><Header title="Редактировать" onBack={() => router.back()} />
    <Field label="СУММА" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={12} />
    <Field label="ОПИСАНИЕ" value={description} onChangeText={setDescription} multiline maxLength={500} />
    <Text style={[t.label, { marginBottom: 8 }]}>КАТЕГОРИЯ</Text>
    <Pressable onPress={() => setPicker(true)} style={[s.card, s.row, { minHeight: 52 }]} accessibilityRole="button">
      <Ionicons name={resolveCategoryIcon(chosen?.icon)} size={22} color={chosen?.color || colors.lavenderDark} /><Text style={[t.body, { flex: 1 }]}>{chosen?.name || 'Выберите категорию'}</Text><Ionicons name="chevron-down" size={20} color={colors.textMuted} />
    </Pressable>
    <Text style={[t.label, { marginBottom: 8 }]}>ДАТА</Text><Button title={date || 'Выберите дату'} onPress={() => setCalendar(true)} secondary />
    <ErrorText message={error} /><Button title="Сохранить" onPress={save} loading={busy} disabled={!row} style={{ marginTop: 20 }} />
    <Sheet visible={picker} title="Категория" onClose={() => setPicker(false)} centered>
      {categories.map((c) => <Pressable key={c.id} onPress={() => { setCategory(c.id); setPicker(false); }} style={[s.row, { minHeight: 52 }]}>
        <Ionicons name={resolveCategoryIcon(c.icon)} size={22} color={c.color || colors.lavenderDark} /><Text style={t.body}>{c.name}</Text>
      </Pressable>)}
    </Sheet>
    <CalendarRange visible={calendar} initialFrom={date} single onClose={() => setCalendar(false)} onApply={(value) => { setDate(value); setCalendar(false); }} />
  </Page>;
}
