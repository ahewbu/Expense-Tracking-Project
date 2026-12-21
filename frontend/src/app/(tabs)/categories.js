import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { resolveCategoryIcon } from '../../theme/categoryIcon';
import { getCategories, createCategory, updateCategory, deleteCategory, errorMessage } from '../../api/transactions';
import { Page, Header, Field, Button, Sheet, Confirm, ErrorText, s } from '../../components/ui';
import CategoryPicker from '../../components/CategoryPicker';
import { colors, text as t } from '../../theme/theme';
import { showToast } from '../../utils/toast';
export default function CategoriesScreen() {
  const [rows, setRows] = useState([]), [selected, setSelected] = useState(null), [modal, setModal] = useState('');
  const [name, setName] = useState(''), [icon, setIcon] = useState('cube-outline'), [color, setColor] = useState(colors.lavenderDark);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = async () => { try { setRows(await getCategories()); setError(''); } catch (e) { setError(errorMessage(e)); } };
  useFocusEffect(useCallback(() => { load(); }, []));
  const open = (category) => { setSelected(category); setName(category?.name || ''); setIcon(resolveCategoryIcon(category?.icon)); setColor(category?.color || colors.lavenderDark); setError(''); setModal('edit'); };
  const save = async () => {
    if (!name.trim()) { setError('Введите название'); return; }
    setBusy(true);
    try {
      const payload = { name: name.trim(), icon, color };
      if (selected) await updateCategory(selected.id, payload); else await createCategory(payload);
      setModal(''); await load(); showToast('success', selected ? 'Категория обновлена' : 'Категория создана');
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteCategory(selected.id); setModal(''); await load(); showToast('success', 'Категория удалена. Траты перенесены в «Прочее»'); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  return <Page><Header title="Категории" /><ErrorText message={error} />
    <FlatList data={rows} keyExtractor={(c) => c.id} onRefresh={load} refreshing={busy} contentContainerStyle={{ paddingBottom: 16 }}
      renderItem={({ item }) => <Pressable onLongPress={() => { setSelected(item); setModal('actions'); }} accessibilityLabel={item.name + ', расходов ' + item.transactions_count} style={[s.card, s.row, { minHeight: 68 }]}>
        <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: (item.color || colors.lavenderDark) + '22' }}>
          <Ionicons name={resolveCategoryIcon(item.icon)} color={item.color || colors.lavenderDark} size={22} />
        </View><Text style={[t.body, { flex: 1 }]}>{item.name}</Text><Text style={t.caption}>{item.transactions_count || 0}</Text>
      </Pressable>} />
    <Button title="Создать категорию" onPress={() => open(null)} style={{ marginBottom: 16 }} />
    <Sheet visible={modal === 'actions'} title={selected?.name} onClose={() => setModal('')} centered>
      <Button title="Редактировать" onPress={() => open(selected)} />
      {selected?.name !== 'Прочее' && <Button title="Удалить" danger onPress={() => setModal('delete')} style={{ marginTop: 12 }} />}
    </Sheet>
    <Sheet visible={modal === 'edit'} title={selected ? 'Редактировать категорию' : 'Создать категорию'} onClose={() => !busy && setModal('')} centered>
      <Field label="Название" value={name} onChangeText={setName} maxLength={100} editable={!busy && selected?.name !== 'Прочее'} />
      <CategoryPicker icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
      <ErrorText message={error} /><Button title="Сохранить" onPress={save} loading={busy} />
    </Sheet>
    <Confirm visible={modal === 'delete'} title="Удалить категорию?" message="Все связанные траты будут перенесены в «Прочее». Финансовые записи сохранятся."
      onCancel={() => !busy && setModal('')} onConfirm={remove} loading={busy} confirmTitle="Удалить" />
  </Page>;
}
