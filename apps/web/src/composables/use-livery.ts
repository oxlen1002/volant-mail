import type { ProviderId } from '@volant/shared/providers';
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import { resolveLivery, type ActiveLivery } from '../constants/liveries.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { syncTitleBarColor } from './use-theme.ts';

/** 添加邮箱时预览所选服务商的涂装 */
const previewedProviderId = ref<ProviderId | null>(null);

/** 由界面外壳调用一次：根据当前所在的邮箱换上对应涂装 */
export function useActiveLivery(): ComputedRef<ActiveLivery> {
  const route = useRoute();
  const accounts = useAccountStore();
  const folders = useFolderStore();

  const activeProviderId = computed<ProviderId | null>(() => {
    if (route.name === 'setup') {
      return previewedProviderId.value;
    }
    const accountId = route.name === 'folder' ? folders.folderById.get(Number(route.params.folderId))?.accountId : route.query.account;
    return typeof accountId === 'string' ? (accounts.accountById.get(accountId)?.providerId ?? null) : null;
  });
  const activeLivery = computed(() => resolveLivery(activeProviderId.value));

  watch(
    activeLivery,
    ({ livery }) => {
      const { style } = document.documentElement;
      style.setProperty('--livery-body', livery.body);
      style.setProperty('--livery-stripe-first', livery.stripes[0]);
      style.setProperty('--livery-stripe-second', livery.stripes[1]);
      syncTitleBarColor();
    },
    { immediate: true },
  );
  return activeLivery;
}

export function usePreviewedLivery(): Ref<ProviderId | null> {
  return previewedProviderId;
}
