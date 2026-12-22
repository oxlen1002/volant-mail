<script setup lang="ts">
import { SHORTCUT_GROUPS } from '../../constants/shortcuts.ts';
</script>

<template>
  <div class="shortcuts">
    <section v-for="group in SHORTCUT_GROUPS" :key="group.title">
      <h3>{{ group.title }}</h3>
      <dl>
        <div v-for="shortcut in group.shortcuts" :key="shortcut.label">
          <dt>{{ shortcut.label }}</dt>
          <dd><kbd v-for="shortcutKey in shortcut.keys" :key="shortcutKey">{{ shortcutKey }}</kbd></dd>
        </div>
      </dl>
    </section>
  </div>
</template>

<style scoped>
.shortcuts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 26px 48px;
  padding-top: 12px;
}

h3 {
  margin-bottom: 4px;
  font-size: 15px;
  font-weight: 650;
}

dl {
  margin: 0;
}

dl div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 40px;
  border-bottom: 1px solid var(--line-soft);
}

dt {
  color: var(--text-secondary);
}

dd {
  display: flex;
  gap: 5px;
  margin: 0;
}

kbd {
  min-width: 25px;
  padding: 0 7px;
  border: 1px solid var(--line);
  border-bottom-width: 2px;
  border-radius: 6px;
  background: var(--surface-paper);
  font: 12px/22px var(--font-ui);
  text-align: center;
}
</style>
