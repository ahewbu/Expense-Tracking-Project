import { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../theme/categoryIcon';
import { Sheet, Button, Field, ErrorText, s } from './ui';
import CategoryPicker from './CategoryPicker';
import { getCategories, createCategory, updateTransaction, errorMessage } from '../api/transactions';
import { colors, text as t } from '../theme/theme';
export default function SuggestCategoryModal({ visible, transaction, suggestedName = '', onFinish }) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('laptop');
  const [color, setColor] = useState(colors.lavenderDark);
  const [step, setStep] = useState(1);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setName(typeof suggestedName === 'string' ? suggestedName.trim().slice(0, 100) : '');
    setStep(1);
    setError('');
    setCreated(null);
    setCategories([]);
    setIcon('laptop');
    setColor(colors.lavenderDark);
    getCategories()
      .then((items) => {
        if (active) setCategories(Array.isArray(items) ? items.filter((c) => c && typeof c.name === 'string') : []);
      })
      .catch((e) => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [visible, suggestedName, transaction?.id]);

  const normalizedName = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  const nameKey = normalizedName.toLocaleLowerCase('ru');
  const isOther = nameKey === 'прочее';
  const invalidName = /[<>'";]/.test(normalizedName) || normalizedName.length > 100;
  const duplicate = !!normalizedName && (isOther || categories.some(
    (c) => c.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru') === nameKey
  ));
  const existingCategories = categories.filter((c) => c.name.trim().toLocaleLowerCase('ru') !== 'прочее');
  const canCreate = !!normalizedName && !invalidName && !duplicate;
  const fallback = transaction?.description?.startsWith('[Сбой');

  const link = async (category) => {
    if (busy || !transaction?.id || !category?.id) return;
    setBusy(true); setError('');
    try { await updateTransaction(transaction.id, { category_id: category.id }); onFinish(); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };

  const create = async () => {
    if (busy || !transaction?.id) return;

    if (!normalizedName) {
      setError('Введите название категории');
      return;
    }

    if (invalidName) {
      setError('Название содержит недопустимые символы или слишком длинное');
      return;
    }

    if (duplicate && !created) {
      setError('Такая категория уже есть');
      return;
    }

    setBusy(true);
    setError('');

    try {
      const category =
        created ||
        await createCategory({
          name: normalizedName,
          icon,
          color,
        });

      setCreated(category);

      await updateTransaction(transaction.id, {
        category_id: category.id,
      });

      onFinish();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return <Sheet visible={visible} title={step === 1 ? 'Категория не нашлась' : 'Иконка и цвет'} onClose={() => {}} dismissible={false} centered>
    {step === 1 ? <View>
      <Ionicons name="sparkles" size={28} color={colors.lavenderDark} />
      <Text style={[t.body, { marginVertical: 12 }]}>Трата пока в «Прочее»</Text>
      {fallback ? <Text style={[t.caption, { marginBottom: 12, color: colors.terracottaDark }]}>ИИ недоступен. Проверьте сумму и описание траты вручную.</Text> : null}
      <Field label="Название" placeholder="Название категории" value={name ?? ''} onChangeText={setName} maxLength={100} editable={!busy}/>
      <ErrorText message={duplicate ? 'Такая категория уже есть' : invalidName ? 'Название содержит недопустимые символы или слишком длинное' : error} />
      <Button title="Создать" onPress={() => setStep(2)} disabled={!canCreate || busy || !transaction?.id}/>
      {existingCategories.length > 0 ? <Text style={[t.caption, { textAlign: 'center', margin: 16 }]}>или выберите</Text> : null}
      {existingCategories.map((c) => <Pressable key={c.id} disabled={busy} onPress={() => link(c)} style={[s.row, { minHeight: 48, paddingVertical: 8 }]}>
        <Ionicons name={resolveCategoryIcon(c.icon)} color={c.color || colors.lavenderDark} size={22} /><Text style={t.body}>{c.name}</Text>
      </Pressable>)}
      <Button title="Оставить в «Прочее»" onPress={onFinish} disabled={busy} secondary />
    </View> : <View>
      <Text style={[t.h2, { marginBottom: 16 }]}>{normalizedName}</Text>
      <CategoryPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
      <ErrorText message={error} />
      <Button title={created ? 'Привязать созданную категорию' : 'Создать'} onPress={create} loading={busy} />
      <Button title="Назад" onPress={() => setStep(1)} secondary disabled={busy || !!created} style={{ marginTop: 8 }} />
    </View>}
  </Sheet>;
}
