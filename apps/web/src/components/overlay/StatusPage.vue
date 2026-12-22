<script setup lang="ts">
import BrandMark from '../brand/BrandMark.vue';

defineProps<{ title: string; description: string; detail?: string | null }>();
</script>

<template>
  <main class="status-page">
    <BrandMark :size="52" />
    <h1>{{ title }}</h1>
    <p>{{ description }}</p>
    <p v-if="detail" class="detail">{{ detail }}</p>
    <div class="actions"><slot /></div>
  </main>
</template>

<style scoped>
.status-page {
  display: grid;
  height: 100%;
  gap: 8px;
  padding: 24px;
  place-content: center;
  justify-items: center;
  background: var(--surface-canvas);
  text-align: center;
}

h1 {
  margin-top: 16px;
  font: 900 30px/1.3 var(--font-display);
}

p {
  max-width: 34em;
  color: var(--text-secondary);
  text-wrap: balance;
}

.detail {
  color: var(--text-tertiary);
  font: 12.5px/1.6 var(--font-code);
}

.actions {
  margin-top: 14px;
}
</style>
