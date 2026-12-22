<!-- 带序号的操作步骤，每一步由使用方以 li 写在插槽里 -->
<template>
  <ol class="step-list"><slot /></ol>
</template>

<style scoped>
.step-list {
  display: grid;
  gap: 9px;
  color: var(--text-secondary);
  counter-reset: step;
}

/* 步骤里可以带按钮：放得下就跟在文字后面，放不下时整个换到下一行，与文字左对齐 */
:slotted(li) {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding-left: 24px;
  overflow-wrap: anywhere;
  counter-increment: step;
}

:slotted(li)::before {
  position: absolute;
  top: 0;
  left: 2px;
  color: var(--accent);
  content: counter(step);
  font: 700 15px/21px var(--font-postal);
}

/* 按钮比一行文字高，不让它撑开所在的行，序号才能与文字对齐 */
:slotted(li) .button {
  margin-block: -4px;
}
</style>
