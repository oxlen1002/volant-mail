<script setup lang="ts">
import { computed } from 'vue';
import { splitByKeywords } from '../../utils/text-highlight.ts';

const { text, keywords } = defineProps<{ text: string; keywords: readonly string[] }>();

const segments = computed(() => splitByKeywords(text, keywords));
</script>

<template>
  <template v-for="(segment, index) in segments" :key="index">
    <mark v-if="segment.isMatch">{{ segment.text }}</mark>
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<style scoped>
mark {
  border-radius: 2px;
  background: light-dark(#ffe9a8, #5c4a16);
  color: inherit;
}
</style>
