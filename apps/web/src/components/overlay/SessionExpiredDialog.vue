<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import BaseDialog from '../base/BaseDialog.vue';
</script>

<template>
  <!-- 盖在原有界面之上而不是替换它：写到一半的信只存在于编辑器里，界面一旦卸载就找不回来 -->
  <BaseDialog :title="`${PRODUCT_NAME} 的后台重新启动过`" :width="420" :is-dismissible="false">
    <p class="guidance">请从桌面快捷方式或命令行再打开一次 {{ PRODUCT_NAME }}。这个窗口随后会自动恢复，没写完的内容也还在。</p>
  </BaseDialog>
</template>

<style scoped>
.guidance {
  color: var(--text-secondary);
}
</style>
