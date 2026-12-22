<script setup lang="ts">
import type { AccountDto, AccountStatus } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useAccountStore } from '../../stores/account-store.ts';
import { useFolderStore } from '../../stores/folder-store.ts';
import { formatClock } from '../../utils/date-format.ts';
import ProviderStamp from '../brand/ProviderStamp.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import SplitFlap from '../motion/SplitFlap.vue';

/** 航显牌：一眼看清每个邮箱有几封未读、什么时候同步过、状态是否正常。点一行就飞往那个邮箱 */

const MAX_DISPLAY_COUNT = 999;
/** 牌面只有两格，用最短的说法；完整的说明留给读屏软件和悬停提示 */
const STATUS_FLAPS: Record<AccountStatus, { text: string; tone: 'normal' | 'busy' | 'alert' }> = {
  online: { text: '准点', tone: 'normal' },
  connecting: { text: '同步', tone: 'busy' },
  syncing: { text: '同步', tone: 'busy' },
  offline: { text: '离线', tone: 'alert' },
  'auth-required': { text: '登录', tone: 'alert' },
};

const accounts = useAccountStore();
const folders = useFolderStore();

function describeRow({ email, failure }: AccountDto, unreadCount: number): string {
  return [email, unreadCount > 0 ? `${unreadCount} 封未读` : '没有未读', failure?.message].filter(Boolean).join('，');
}

const rows = computed(() =>
  accounts.accounts.map((account) => {
    const unreadCount = folders.findRoleFolder(account.id, 'inbox')?.unreadCount ?? 0;
    return {
      account,
      unreadText: String(Math.min(unreadCount, MAX_DISPLAY_COUNT)),
      syncedAtText: account.lastSyncedAt === null ? '--:--' : formatClock(account.lastSyncedAt),
      status: STATUS_FLAPS[account.status],
      description: describeRow(account, unreadCount),
    };
  }),
);
</script>

<template>
  <section class="board" aria-label="各邮箱动态">
    <AirmailStripe class="edge" />
    <div class="row is-heading" aria-hidden="true"><span>邮箱</span><span>未读</span><span>同步于</span><span>状态</span></div>
    <ul>
      <li v-for="({ account, unreadText, syncedAtText, status, description }, index) in rows" :key="account.id">
        <RouterLink class="row" :to="{ name: 'mail', params: { scope: 'inbox' }, query: { account: account.id } }" :aria-label="description">
          <span class="destination"><ProviderStamp :provider-id="account.providerId" :width="21" /><span class="truncate">{{ account.email }}</span></span>
          <SplitFlap :text="unreadText" :length="3" :order="index * 2" />
          <SplitFlap :text="syncedAtText" :length="5" :order="index * 2 + 2" class="time" />
          <SplitFlap :text="status.text" :length="2" :order="index * 2 + 5" :class="`is-${status.tone}`" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* 牌面在浅色与深色界面里都是同一块深色金属板 */
.board {
  overflow: hidden;
  border-radius: var(--radius-large);
  background: #0b1230;
  color: #dfe5ff;
  box-shadow: 0 18px 44px light-dark(rgb(11 18 48 / 26%), rgb(0 0 0 / 44%));
}

.edge {
  --stripe-first: var(--livery-stripe-first);
  --stripe-second: #ffffff;
  --stripe-height: 7px;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 58px 96px 40px;
  align-items: center;
  gap: 18px;
  height: 48px;
  padding: 0 20px;
  color: inherit;
  text-decoration: none;
}

.is-heading {
  height: 36px;
  color: #a9b4e0;
  font-size: 12px;
}

ul {
  padding-bottom: 10px;
}

a.row {
  transition: background-color var(--duration-quick);
}

a.row:hover {
  background: rgb(255 255 255 / 9%);
}

a.row:focus-visible {
  border-radius: 0;
  box-shadow: inset 0 0 0 2px #ffffff;
}

.destination {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
}

.destination .stamp {
  transition: rotate var(--duration-spring) var(--ease-spring);
}

a.row:hover .stamp {
  rotate: -8deg;
}

.time {
  --flap-color: #dfe5ff;
}

.is-normal {
  --flap-color: #86e3b0;
  --flap-font-size: 14px;
  --flap-width: 19px;
}

.is-busy {
  --flap-color: #ffc933;
  --flap-font-size: 14px;
  --flap-width: 19px;
}

.is-alert {
  --flap-color: #ff8f78;
  --flap-font-size: 14px;
  --flap-width: 19px;
}

@container reader (max-width: 520px) {
  .row {
    grid-template-columns: minmax(0, 1fr) 58px 40px;
  }

  .row > :nth-child(3) {
    display: none;
  }
}
</style>
