import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import AuthForm from '../src/components/AuthForm';
import SuggestCategoryModal from '../src/components/SuggestCategoryModal';
import TransactionCard from '../src/components/TransactionCard';
import InsightsModal from '../src/components/InsightsModal';
import CategoryPicker, { ICONS, PALETTE } from '../src/components/CategoryPicker';
import * as api from '../src/api/transactions';
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock('../src/api/transactions', () => ({
  register: jest.fn(), login: jest.fn(), getCategories: jest.fn(), createCategory: jest.fn(), updateTransaction: jest.fn(),
  errorMessage: (error) => error.message,
}));
jest.mock('../src/api/auth', () => ({ saveToken: jest.fn() }));
jest.mock('../src/utils/toast', () => ({ showToast: jest.fn() }));
beforeEach(() => { jest.clearAllMocks(); api.getCategories.mockResolvedValue([{ id: 'existing', name: 'Спорт', icon: 'bicycle', color: '#6C5CE7' }]); });
function renderReady(component) {
  return render(component);
}
test('registration rejects mismatched passwords without sending request', async () => {
  const ui = await renderReady(<AuthForm registration />);
  await fireEvent.changeText(ui.getByLabelText('Email'), 'user@example.org');
  await fireEvent.changeText(ui.getByLabelText('ФИО'), 'Имя');
  await fireEvent.changeText(ui.getByLabelText('Пароль'), 'Strong!123');
  await fireEvent.changeText(ui.getByLabelText('Подтвердите пароль'), 'Different!123');
  await fireEvent.press(ui.getByLabelText('Зарегистрироваться'));
  expect(ui.getByText('Пароли не совпадают')).toBeTruthy();
  expect(api.register).not.toHaveBeenCalled();
});
test('category picker provides all 35 icons and 20 colors', async () => {
  expect(ICONS).toHaveLength(35); expect(PALETTE).toHaveLength(20);
  const onIcon = jest.fn(), onColor = jest.fn();
  const ui = await renderReady(<CategoryPicker icon="cart" color="#6C5CE7" onIcon={onIcon} onColor={onColor} />);
  await fireEvent.press(ui.getByLabelText('Иконка laptop')); await fireEvent.press(ui.getByLabelText('Цвет #10B981'));
  expect(onIcon).toHaveBeenCalledWith('laptop'); expect(onColor).toHaveBeenCalledWith('#10B981');
});
test('suggested category can be replaced with existing category', async () => {
  const finish = jest.fn(); api.updateTransaction.mockResolvedValue({});
  const ui = await renderReady(<SuggestCategoryModal visible transaction={{ id: 'expense' }} suggestedName="Подписки" onFinish={finish} />);
  await waitFor(() => expect(ui.getByText('Спорт')).toBeTruthy());
  await fireEvent.press(ui.getByText('Спорт'));
  await waitFor(() => expect(api.updateTransaction).toHaveBeenCalledWith('expense', { category_id: 'existing' }));
  expect(finish).toHaveBeenCalledTimes(1);
});
test('suggested category keeps selection when linking fails', async () => {
  api.createCategory.mockResolvedValue({ id: 'new-category' });
  api.updateTransaction.mockRejectedValueOnce(new Error('Network')).mockResolvedValue({});
  const finish = jest.fn();
  const ui = await renderReady(<SuggestCategoryModal visible transaction={{ id: 'expense' }} suggestedName="Подписки" onFinish={finish} />);
  await fireEvent.press(ui.getByLabelText('Создать'));
  await fireEvent.press(ui.getByLabelText('Иконка laptop'));
  await fireEvent.press(ui.getByLabelText('Создать'));
  await waitFor(() => expect(ui.getByText('Network')).toBeTruthy());
  await fireEvent.press(ui.getByLabelText('Привязать созданную категорию'));
  await waitFor(() => expect(finish).toHaveBeenCalled());
  expect(api.createCategory).toHaveBeenCalledTimes(1);
});
test('only two taps on confirmation control confirm expense', async () => {
  const confirm = jest.fn().mockResolvedValue(), menu = jest.fn();
  const row = { id: 'expense', description: 'Кофе', category_name: 'Кафе', amount: 300, status: 'pending', transaction_date: '2026-12-14T12:00:00Z' };
  const ui = await renderReady(<TransactionCard transaction={row} onConfirm={confirm} onLongPress={menu} />);
  await fireEvent.press(ui.getByLabelText('Подтвердить расход двойным нажатием'));
  expect(confirm).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByLabelText('Нажмите ещё раз для подтверждения'));
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
});

test('failed analysis does not invent zero expenses and offers retry', async () => {
  const retry = jest.fn();
  const ui = await renderReady(<InsightsModal visible data={null} error="Сервис временно недоступен" onRetry={retry} onClose={jest.fn()} />);
  expect(ui.getByText('Анализ недоступен')).toBeTruthy();
  expect(ui.queryByText('Расходов — 0')).toBeNull();
  expect(ui.queryByText('0 ₽')).toBeNull();
  await fireEvent.press(ui.getByLabelText('Повторить загрузку'));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('only rejected credentials count towards the five-attempt login limit', async () => {
  const ui = await renderReady(<AuthForm />);
  await fireEvent.changeText(ui.getByLabelText('Email'), 'user@example.org');
  await fireEvent.changeText(ui.getByLabelText('Пароль'), 'Strong!123');

  api.login.mockRejectedValue(new Error('Нет подключения'));
  for (let attempt = 0; attempt < 5; attempt++) {
    await fireEvent.press(ui.getByLabelText('Войти'));
  }
  expect(ui.getByLabelText('Войти')).toBeTruthy();

  api.login.mockRejectedValue(Object.assign(new Error('Неверные данные'), { response: { status: 401 } }));
  for (let attempt = 0; attempt < 5; attempt++) {
    await fireEvent.press(ui.getByLabelText('Войти'));
  }
  expect(ui.getByLabelText('Попробуйте через 60 с')).toBeTruthy();
});
