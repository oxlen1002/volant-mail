<script setup lang="ts">
import { PROVIDER_CATALOG, type ProviderCategory } from '@volant/shared/providers';
import BaseIcon from '../base/BaseIcon.vue';
import BaseSegmentedControl from '../base/BaseSegmentedControl.vue';

export type CategoryFilter = ProviderCategory | 'all';

const category = defineModel<CategoryFilter>('category', { required: true });
const keyword = defineModel<string>('keyword', { required: true });
const emit = defineEmits<{ confirm: [] }>();

const countCategory = (target: ProviderCategory): number => PROVIDER_CATALOG.filter((provider) => provider.category === target).length;

const CATEGORY_OPTIONS: ReadonlyArray<{ value: CategoryFilter; label: string; count: number }> = [
  { value: 'all', label: '全部服务商', count: PROVIDER_CATALOG.length },
  { value: 'personal', label: '个人与常规', count: countCategory('personal') },
  { value: 'business', label: '企业与自定义', count: countCategory('business') },
];
</script>

<template>
  <div class="filter-bar">
    <BaseSegmentedControl v-model="category" is-plain label="服务商类别" :options="CATEGORY_OPTIONS" />
    <label class="search">
      <BaseIcon name="magnifying-glass" :size="16" />
      <input v-model="keyword" type="text" placeholder="搜索服务商或域名" aria-label="搜索服务商或域名" spellcheck="false" autocomplete="off" @keydown.enter="emit('confirm')" />
    </label>
  </div>
</template>

<style scoped>
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 7px;
  min-width: 170px;
  max-width: 240px;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--radius-medium);
  background: var(--surface-field);
  color: var(--text-tertiary);
  transition: background-color var(--duration-normal);
}

.search:focus-within {
  background: var(--surface-pressed);
  box-shadow: 0 0 0 2px var(--accent);
}

input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-primary);
}

input:focus-visible {
  box-shadow: none;
}

input::placeholder {
  color: var(--text-tertiary);
}

@media (max-width: 759px) {
  .search {
    max-width: none;
  }
}
</style>
