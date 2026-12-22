<script setup lang="ts">
import type { DraftAttachmentDto } from '@volant/shared/contracts';
import { getDraftAttachmentUrl } from '../../api/draft-api.ts';
import type { PendingUpload } from '../../stores/composer-store.ts';
import { formatBytes } from '../../utils/byte-format.ts';
import { getFileKind, isPreviewableImage } from '../../utils/file-kind.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseSpinner from '../base/BaseSpinner.vue';

defineProps<{ draftId: string; attachments: DraftAttachmentDto[]; pendingUploads: PendingUpload[] }>();
const emit = defineEmits<{ remove: [attachmentId: string] }>();
</script>

<template>
  <ul class="attachments" aria-label="附件">
    <li v-for="attachment in attachments" :key="attachment.id" :title="attachment.fileName">
      <img v-if="isPreviewableImage(attachment.contentType)" :src="getDraftAttachmentUrl(draftId, attachment.id)" alt="" loading="lazy" />
      <BaseIcon v-else :name="getFileKind(attachment.fileName).icon" :size="22" :style="{ color: getFileKind(attachment.fileName).tint }" />
      <span class="name truncate">{{ attachment.fileName }}</span>
      <span class="size">{{ formatBytes(attachment.sizeBytes) }}</span>
      <button type="button" :aria-label="`移除附件 ${attachment.fileName}`" @click="emit('remove', attachment.id)"><BaseIcon name="x" :size="12" /></button>
    </li>
    <li v-for="upload in pendingUploads" :key="`upload-${upload.id}`" class="is-pending">
      <BaseSpinner :size="16" />
      <span class="name truncate">{{ upload.fileName }}</span>
      <span class="size">{{ formatBytes(upload.sizeBytes) }}</span>
    </li>
  </ul>
</template>

<style scoped>
.attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  max-height: 132px;
  padding: 2px 20px 10px;
  overflow: auto;
}

li {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 8px;
  width: 218px;
  height: 44px;
  padding: 0 6px 0 9px;
  border: 1px solid var(--line);
  border-radius: var(--radius-medium);
}

li > img,
li > .icon,
li > .spinner {
  grid-row: span 2;
  justify-self: center;
}

img {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  object-fit: cover;
}

.name {
  align-self: end;
  font-size: 13px;
  line-height: 1.35;
}

.size {
  grid-column: 2;
  align-self: start;
  color: var(--text-tertiary);
  font-size: 11.5px;
  line-height: 1.35;
}

button {
  display: grid;
  grid-row: 1 / span 2;
  grid-column: 3;
  width: 24px;
  height: 24px;
  place-items: center;
  border-radius: 50%;
  color: var(--text-tertiary);
}

button:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.is-pending {
  opacity: 0.7;
}
</style>
