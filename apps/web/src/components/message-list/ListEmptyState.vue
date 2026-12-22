<script setup lang="ts">
import FlightIllustration from '../brand/FlightIllustration.vue';

defineProps<{ title: string; hint: string }>();
</script>

<template>
  <div class="empty">
    <FlightIllustration :width="216" />
    <h2>{{ title }}</h2>
    <p>{{ hint }}</p>
    <slot />
  </div>
</template>

<style scoped>
.empty {
  display: grid;
  gap: 6px;
  justify-items: center;
  padding: 72px 28px 40px;
  text-align: center;
}

h2 {
  margin-top: 20px;
  font: 850 20px/1.4 var(--font-display);
}

p {
  max-width: 26em;
  color: var(--text-tertiary);
  text-wrap: balance;
}
</style>
