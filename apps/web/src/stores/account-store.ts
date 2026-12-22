import type { AccountDto, UpdateAccountBody } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { accountApi } from '../api/account-api.ts';

export const useAccountStore = defineStore('account', () => {
  const accounts = shallowRef<AccountDto[]>([]);

  const accountById = computed(() => new Map(accounts.value.map((account) => [account.id, account])));
  const hasMultipleAccounts = computed(() => accounts.value.length > 1);
  const isSynchronizing = computed(() => accounts.value.some(({ status }) => status === 'connecting' || status === 'syncing'));

  function replaceAll(nextAccounts: AccountDto[]): void {
    accounts.value = [...nextAccounts].sort((left, right) => left.sortOrder - right.sortOrder);
  }

  async function load(): Promise<void> {
    replaceAll(await accountApi.list());
  }

  function upsert(account: AccountDto): void {
    replaceAll([...accounts.value.filter(({ id }) => id !== account.id), account]);
  }

  function removeLocally(accountId: string): void {
    accounts.value = accounts.value.filter(({ id }) => id !== accountId);
  }

  async function update(accountId: string, changes: UpdateAccountBody): Promise<void> {
    upsert(await accountApi.update(accountId, changes));
  }

  /** 调整顺序：把账户移动到目标位置，并为受影响的账户重新编号 */
  async function reorder(accountId: string, targetIndex: number): Promise<void> {
    const account = accountById.value.get(accountId);
    if (!account) {
      return;
    }
    const reordered = accounts.value.filter(({ id }) => id !== accountId);
    reordered.splice(targetIndex, 0, account);
    const changedAccounts = reordered
      .map((item, index) => ({ ...item, sortOrder: index }))
      .filter((item) => accountById.value.get(item.id)?.sortOrder !== item.sortOrder);
    replaceAll(reordered.map((item, index) => ({ ...item, sortOrder: index })));
    await Promise.all(changedAccounts.map(({ id, sortOrder }) => accountApi.update(id, { sortOrder })));
  }

  async function remove(accountId: string): Promise<void> {
    await accountApi.remove(accountId);
    removeLocally(accountId);
  }

  async function synchronizeAll(): Promise<void> {
    await Promise.allSettled(accounts.value.map(({ id }) => accountApi.synchronize(id)));
  }

  return {
    accounts,
    accountById,
    hasMultipleAccounts,
    isSynchronizing,
    load,
    upsert,
    update,
    reorder,
    remove,
    removeLocally,
    synchronizeAll,
  };
});
