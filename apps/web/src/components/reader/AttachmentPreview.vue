<script setup lang="ts">
import type { AttachmentDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { getAttachmentUrl } from '../../api/message-api.ts';
import { formatBytes } from '../../utils/byte-format.ts';
import { downloadFile } from '../../utils/download.ts';
import { isPreviewableImage } from '../../utils/file-kind.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseDialog from '../base/BaseDialog.vue';

const { messageId, attachment } = defineProps<{ messageId: number; attachment: AttachmentDto }>();
const emit = defineEmits<{ close: [] }>();

const source = computed(() => getAttachmentUrl(messageId, attachment.id));
const isImage = computed(() => isPreviewableImage(attachment.contentType));
</script>

<template>
  <BaseDialog :title="attachment.fileName" :description="formatBytes(attachment.sizeBytes)" :width="1040" @close="emit('close')">
    <div v-if="isImage" class="image"><img :src="source" :alt="attachment.fileName" /></div>
    <iframe v-else :src="source" :title="attachment.fileName" />
    <template #actions>
      <BaseButton variant="primary" icon="download-simple" @click="downloadFile(getAttachmentUrl(messageId, attachment.id, { isDownload: true }))">下载</BaseButton>
    </template>
  </BaseDialog>
</template>

<style scoped>
.image {
  display: grid;
  min-height: 200px;
  max-height: calc(100vh - 230px);
  place-items: center;
  overflow: auto;
  border-radius: var(--radius-medium);
  /* 棋盘格底纹，透明图片也能看清边界 */
  background: repeating-conic-gradient(var(--surface-sunken) 0 25%, var(--surface-raised) 0 50%) 0 0 / 20px 20px;
}

img {
  max-width: 100%;
  max-height: calc(100vh - 230px);
}

iframe {
  width: 100%;
  height: calc(100vh - 230px);
  border: 0;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
}
</style>
