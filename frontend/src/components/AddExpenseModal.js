import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Sheet, Button, Field, ErrorText } from './ui';
import SuggestCategoryModal from './SuggestCategoryModal';
import { normalizeTransactionResult, errorMessage } from '../api/transactions';
import { getCachedProfile } from '../api/auth';
import { operationContext, submitText } from '../services/offline';
import { showToast } from '../utils/toast';
import { text as t } from '../theme/theme';
export default function AddExpenseModal({ visible, onClose, onExpenseAdded, initialText = '' }) {
  const [text, setText] = useState(typeof initialText === 'string' ? initialText : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggest, setSuggest] = useState(null);
  const context = useRef(null);
  const finish = () => { setSuggest(null); setText(''); context.current = null; onExpenseAdded?.(); onClose(); };
  const submit = async () => {
    if (busy || !text.trim()) return;
    setBusy(true); setError('');
    try {
      const owner = (await getCachedProfile())?.id;
      if (!owner) throw new Error('Войдите в аккаунт');
      context.current ||= operationContext(owner);
      const raw = await submitText(text.trim(), context.current);
      if (raw.local) { showToast('info', 'Трата сохранена локально'); finish(); return; }
      const result = normalizeTransactionResult(raw);
      const isOther = result.transaction.category_name?.trim().toLocaleLowerCase('ru') === 'прочее';
      const isAIFailure = result.transaction.description?.startsWith('[Сбой');
      if (isAIFailure) showToast('warning', 'ИИ недоступен. Проверьте сумму и описание траты');
      if (isOther || result.categoryMatch !== 'exact' || isAIFailure) {
        setSuggest(result); return;
      }
      finish();
    } catch (e) { setError(e.response ? errorMessage(e) : e.message); }
    finally { setBusy(false); }
  };
  return <>
    <Sheet visible={visible && !suggest} title="Новая трата" onClose={() => !busy && onClose()}>
      <Text style={[t.caption, { marginBottom: 16 }]}>Например, «Кофе 300 рублей вчера»</Text>
      <Field placeholder="На что потратили?" value={text} onChangeText={(value) => { setText(value); context.current = null; }}
        multiline maxLength={500} editable={!busy} style={{ minHeight: 80 }} />
      <ErrorText message={error} />
      <Button title={busy ? 'Распознаю...' : 'Распознать'} onPress={submit} loading={busy} disabled={!text.trim()} />
    </Sheet>
    <SuggestCategoryModal visible={!!suggest} transaction={suggest?.transaction} suggestedName={suggest?.suggestedNewCategory ?? ''} onFinish={finish} />
  </>;
}
