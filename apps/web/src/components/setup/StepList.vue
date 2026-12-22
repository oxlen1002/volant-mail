<!-- 带序号的操作步骤，每一步由使用方以 li 写在插槽里 -->
<template>
  <ol class="step-list"><slot /></ol>
</template>

<style scoped>
.step-list {
  display: grid;
  gap: 7px;
  color: var(--text-secondary);
  counter-reset: step;
}

:slotted(li) {
  position: relative;
  padding-left: 24px;
  counter-increment: step;
}

:slotted(li)::before {
  position: absolute;
  left: 2px;
  color: var(--accent);
  content: counter(step);
  font: 700 15px/21px var(--font-postal);
}

:slotted(li) .button {
  margin-left: 6px;
  vertical-align: middle;
}
</style>
