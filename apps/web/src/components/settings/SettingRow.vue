<script setup lang="ts">
defineProps<{ label: string; description?: string }>();
</script>

<template>
  <div class="setting-row">
    <div class="text">
      <p class="label">{{ label }}</p>
      <p v-if="description || $slots.description" class="description"><slot name="description">{{ description }}</slot></p>
    </div>
    <div class="control"><slot /></div>
  </div>
</template>

<style scoped>
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  min-height: 60px;
  padding: 13px 0;
}

.setting-row + .setting-row {
  border-top: 1px solid var(--line-soft);
}

.text {
  flex: 1;
  min-width: 0;
}

.label {
  font-weight: 560;
}

.description {
  margin-top: 1px;
  color: var(--text-secondary);
  font-size: 13px;
}

.control {
  flex: none;
}

@media (max-width: 620px) {
  .setting-row {
    flex-wrap: wrap;
    gap: 10px;
  }

  .text {
    flex-basis: 220px;
  }
}
</style>
