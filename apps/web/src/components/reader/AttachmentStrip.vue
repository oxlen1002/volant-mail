<script setup lang="ts">
import type { AttachmentDto } from '@volant/shared/contracts';
import { computed, shallowRef } from 'vue';
import { getAttachmentUrl } from '../../api/message-api.ts';
import { formatBytes } from '../../utils/byte-format.ts';
import { downloadFile } from '../../utils/download.ts';
import { getFileKind, isPdf, isPreviewableImage } from '../../utils/file-kind.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import { AttachmentPreview } from '../lazy-components.ts';

/** 缩略图直接使用原图，过大的图片只显示图标，避免一打开就下载几十兆 */
const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024;

const { messageId, attachments } = defineProps<{ messageId: number; attachments: AttachmentDto[] }>();

const previewedAttachment = shallowRef<AttachmentDto | null>(null);
const totalBytes = computed(() => attachments.reduce((total, { sizeBytes }) => total + sizeBytes, 0));

function canPreview({ contentType, fileName }: AttachmentDto): boolean {
  return isPreviewableImage(contentType) || isPdf(contentType, fileName);
}

function hasThumbnail({ contentType, sizeBytes }: AttachmentDto): boolean {
  return isPreviewableImage(contentType) && sizeBytes <= MAX_THUMBNAIL_BYTES;
}

function download({ id }: AttachmentDto): void {
  downloadFile(getAttachmentUrl(messageId, id, { isDownload: true }));
}

function open(attachment: AttachmentDto): void {
  if (canPreview(attachment)) {
    previewedAttachment.value = attachment;
  } else {
    download(attachment);
  }
}
</script>

<template>
  <section class="strip" aria-label="附件">
    <header>
      <BaseIcon name="paperclip" :size="15" />
      {{ attachments.length }} 个附件 · {{ formatBytes(totalBytes) }}
      <BaseButton v-if="attachments.length > 1" size="small" variant="quiet" icon="download-simple" @click="attachments.forEach(download)">全部下载</BaseButton>
    </header>
    <ul>
      <li v-for="attachment in attachments" :key="attachment.id">
        <button class="card" type="button" :title="attachment.fileName" @click="open(attachment)">
          <span class="thumbnail" :style="{ color: getFileKind(attachment.fileName).tint }">
            <img v-if="hasThumbnail(attachment)" :src="getAttachmentUrl(messageId, attachment.id)" alt="" loading="lazy" />
            <BaseIcon v-else :name="getFileKind(attachment.fileName).icon" :size="26" />
          </span>
          <span class="name truncate">{{ attachment.fileName }}</span>
          <span class="meta">{{ getFileKind(attachment.fileName).label }} · {{ formatBytes(attachment.sizeBytes) }}</span>
        </button>
        <button v-tooltip="'下载'" class="download" type="button" :aria-label="`下载 ${attachment.fileName}`" @click="download(attachment)">
          <BaseIcon name="download-simple" :size="16" />
        </button>
      </li>
    </ul>
    <AttachmentPreview v-if="previewedAttachment" :message-id="messageId" :attachment="previewedAttachment" @close="previewedAttachment = null" />
  </section>
</template>

<style scoped>
.strip {
  display: grid;
  gap: 8px;
}

header {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  color: var(--text-tertiary);
  font-size: 13px;
}

ul {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

li {
  position: relative;
  width: 232px;
}

.card {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  column-gap: 11px;
  width: 100%;
  padding: 9px 38px 9px 10px;
  border: 1px solid var(--line);
  border-radius: 11px;
  transition:
    border-color var(--duration-quick),
    background-color var(--duration-quick),
    transform var(--duration-spring) var(--ease-spring);
}

.card:hover {
  border-color: var(--accent);
  background: var(--surface-sunken);
  transform: translateY(-2px) rotate(-0.6deg);
}

.thumbnail {
  display: grid;
  grid-row: span 2;
  width: 40px;
  height: 40px;
  place-items: center;
  overflow: hidden;
  border-radius: var(--radius-small);
  background: color-mix(in srgb, currentcolor 11%, transparent);
}

.thumbnail img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.name {
  align-self: end;
  font-size: 13.5px;
  line-height: 1.4;
}

.meta {
  align-self: start;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.4;
}

.download {
  position: absolute;
  top: 50%;
  right: 8px;
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: var(--radius-small);
  color: var(--text-tertiary);
  transform: translateY(-50%);
}

.download:hover {
  background: var(--surface-hover);
  color: var(--accent);
}
</style>
