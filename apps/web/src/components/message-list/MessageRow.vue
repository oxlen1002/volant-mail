<script setup lang="ts">
import type { AccountDto, MessageSummaryDto } from '@volant/shared/contracts';
import { getShortName } from '@volant/shared/mail-address';
import { computed, useTemplateRef } from 'vue';
import { useLandmark } from '../../composables/use-landmark.ts';
import { formatFullTime, formatListTime } from '../../utils/date-format.ts';
import BaseIcon from '../base/BaseIcon.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import SenderSeal from '../brand/SenderSeal.vue';
import HighlightedText from './HighlightedText.vue';

const { message, isChecked, isChecking, isCompact } = defineProps<{
  message: MessageSummaryDto;
  /** 聚合视图里用邮票标明邮件属于哪个账户 */
  account: AccountDto | null;
  now: number;
  keywords: readonly string[];
  isSelected: boolean;
  isChecked: boolean;
  /** 已进入多选状态，所有行都显示复选框 */
  isChecking: boolean;
  isCompact: boolean;
}>();

const emit = defineEmits<{
  open: [];
  toggleCheck: [event: MouseEvent];
  toggleStar: [];
  toggleRead: [];
  archive: [];
  remove: [];
}>();

/** 已发送与草稿里关心的是写给谁 */
const isOutgoing = computed(() => message.folderRole === 'sent' || message.folderRole === 'drafts' || message.isDraft);
const correspondent = computed(() => (isOutgoing.value ? message.to[0] : message.from) ?? { name: '', address: '' });
const correspondentLabel = computed(() => {
  if (!isOutgoing.value) {
    return message.from ? getShortName(message.from) : '（未知发件人）';
  }
  return message.to.length > 0 ? message.to.map(getShortName).join('、') : '（未填写收件人）';
});
const subject = computed(() => message.subject.trim() || '（无主题）');
/** 图标对读屏软件不可见，用文字补充同样的信息 */
const statusLabel = computed(() =>
  [
    !message.isRead && '未读',
    message.isAnswered && '已回复',
    message.isForwarded && '已转发',
    message.hasAttachments && '有附件',
    message.isStarred && '已加星标',
  ]
    .filter(Boolean)
    .join('，'),
);

/** 打开邮件时，头像会从这一行飞到信头 */
const seal = useTemplateRef<InstanceType<typeof SenderSeal>>('seal');
useLandmark(() => `sender-${message.id}`, seal);

function handleClick(event: MouseEvent): void {
  if (event.shiftKey || event.ctrlKey || event.metaKey) {
    emit('toggleCheck', event);
  } else {
    emit('open');
  }
}
</script>

<template>
  <div
    class="row"
    :class="{
      'is-unread': !message.isRead,
      'is-selected': isSelected,
      'is-checked': isChecked,
      'is-checking': isChecking,
      'is-compact': isCompact,
    }"
    role="option"
    :aria-selected="isSelected"
    @click="handleClick"
  >
    <span class="unread-flag" aria-hidden="true" />
    <button
      class="avatar"
      type="button"
      role="checkbox"
      :aria-checked="isChecked"
      :aria-label="`选择：${subject}`"
      tabindex="-1"
      @click.stop="emit('toggleCheck', $event)"
    >
      <SenderSeal ref="seal" class="seal" :name="correspondent.name" :address="correspondent.address" :size="isCompact ? 34 : 42" />
      <span class="checkbox"><BaseIcon v-if="isChecked" name="check" :size="13" /></span>
    </button>

    <div class="content">
      <div class="line">
        <span class="correspondent truncate"><HighlightedText :text="correspondentLabel" :keywords="keywords" /></span>
        <span class="status">
          <BaseIcon v-if="message.isAnswered" name="arrow-bend-up-left" :size="13" />
          <BaseIcon v-else-if="message.isForwarded" name="arrow-bend-up-right" :size="13" />
          <BaseIcon v-if="message.hasAttachments" name="paperclip" :size="14" />
          <Transition name="star"><BaseIcon v-if="message.isStarred" class="star" name="star-fill" :size="14" /></Transition>
          <span class="visually-hidden">{{ statusLabel }}</span>
        </span>
        <time :title="formatFullTime(message.receivedAt)">{{ formatListTime(message.receivedAt, now) }}</time>
      </div>
      <div class="line">
        <span class="subject truncate"><HighlightedText :text="subject" :keywords="keywords" /></span>
        <ProviderStamp v-if="account && isCompact" class="stamp" :provider-id="account.providerId" :width="14" />
      </div>
      <div v-if="!isCompact" class="line">
        <span class="snippet truncate"><HighlightedText :text="message.snippet" :keywords="keywords" /></span>
        <ProviderStamp v-if="account" class="stamp" :provider-id="account.providerId" :width="15" />
      </div>
    </div>

    <div class="actions" @click.stop>
      <button v-tooltip="{ text: message.isStarred ? '取消星标' : '加星标', shortcut: 'S' }" type="button" tabindex="-1" :aria-label="message.isStarred ? '取消星标' : '加星标'" @click="emit('toggleStar')">
        <BaseIcon :name="message.isStarred ? 'star-fill' : 'star'" :size="16" :class="{ star: message.isStarred }" />
      </button>
      <button v-tooltip="{ text: message.isRead ? '标为未读' : '标为已读', shortcut: 'U' }" type="button" tabindex="-1" :aria-label="message.isRead ? '标为未读' : '标为已读'" @click="emit('toggleRead')">
        <BaseIcon :name="message.isRead ? 'envelope-simple' : 'envelope-open'" :size="16" />
      </button>
      <button v-if="message.folderRole !== 'archive'" v-tooltip="{ text: '归档', shortcut: 'E' }" type="button" tabindex="-1" aria-label="归档" @click="emit('archive')">
        <BaseIcon name="archive" :size="16" />
      </button>
      <button v-tooltip="{ text: '删除', shortcut: 'Delete' }" type="button" tabindex="-1" aria-label="删除" @click="emit('remove')">
        <BaseIcon name="trash" :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 13px;
  height: 100%;
  margin: 0 10px;
  padding: 14px 14px 0 16px;
  border-radius: var(--radius-large);
  cursor: default;
  transition: background-color var(--duration-quick);
}

.row:hover {
  background: var(--surface-hover);
}

.is-checked,
.is-checked:hover {
  background: var(--accent-wash);
}

/* 选中的底块由列表统一绘制并滑动过来，这里只把文字换成浅色 */
.is-selected,
.is-selected:hover {
  --text-primary: #ffffff;
  --text-secondary: rgb(255 255 255 / 94%);
  --text-tertiary: rgb(255 255 255 / 84%);
  --signal-text: #ffffff;
  --signal: var(--livery-stripe-second);
  --star: var(--livery-stripe-second);

  background: transparent;
}

/* 未读：一面前倾的小旗，读完就收起来 */
.unread-flag {
  position: absolute;
  top: 22px;
  left: 5px;
  width: 5px;
  height: 26px;
  border-radius: 1.5px;
  background: var(--signal);
  opacity: 0;
  transform: skewX(var(--slant)) scaleY(0);
  transition:
    opacity var(--duration-normal),
    transform var(--duration-spring) var(--ease-spring);
}

.is-unread .unread-flag {
  opacity: 1;
  transform: skewX(var(--slant));
}

.avatar {
  position: relative;
  flex: none;
  cursor: pointer;
}

.avatar .seal {
  transition:
    opacity var(--duration-quick),
    rotate var(--duration-spring) var(--ease-spring),
    scale var(--duration-spring) var(--ease-spring);
}

.is-selected .avatar .seal {
  box-shadow: 0 0 0 2px rgb(255 255 255 / 88%);
}

/* 点击范围是整个头像，看到的是标准大小的复选框 */
.checkbox {
  position: absolute;
  inset: 0;
  display: grid;
  width: 22px;
  height: 22px;
  margin: auto;
  place-items: center;
  border: 2px solid var(--text-tertiary);
  border-radius: var(--radius-small);
  background: var(--surface-raised);
  color: var(--text-on-accent);
  opacity: 0;
  transition: transform var(--duration-spring) var(--ease-spring);
  transform: scale(0.5) rotate(-30deg);
}

.avatar:hover .checkbox,
.is-checking .checkbox {
  opacity: 1;
  transform: none;
}

.avatar:hover .seal,
.is-checking .seal {
  opacity: 0;
  scale: 0.7;
}

.is-checked .checkbox {
  border-color: var(--accent);
  background: var(--accent);
}

.content {
  display: grid;
  flex: 1;
  gap: 1px;
  min-width: 0;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 22px;
}

.correspondent,
.subject,
.snippet,
.status,
time {
  transition: color var(--duration-normal);
}

.correspondent {
  flex: 1;
  color: var(--text-secondary);
  font-size: 15px;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-tertiary);
}

.star {
  color: var(--star);
}

.star-enter-active {
  animation: star-land var(--duration-spring) var(--ease-spring);
}

.star-leave-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-normal) var(--ease-out);
}

.star-leave-to {
  opacity: 0;
  transform: translateY(8px) rotate(60deg) scale(0.4);
}

@keyframes star-land {
  from {
    transform: rotate(-144deg) scale(0);
  }
}

time {
  flex: none;
  color: var(--text-tertiary);
  font: 600 13px/1 var(--font-postal);
}

.subject {
  flex: 1;
  color: var(--text-secondary);
}

.snippet {
  flex: 1;
  color: var(--text-tertiary);
  font-size: 13px;
}

.is-unread .correspondent {
  color: var(--text-primary);
  font-weight: 750;
}

.is-unread .subject {
  color: var(--text-primary);
  font-weight: 650;
}

.is-unread time {
  color: var(--signal-text);
}

.stamp {
  margin-right: 1px;
}

/* 指针移上来时从右侧滑出，不占布局 */
.actions {
  position: absolute;
  top: 9px;
  right: 10px;
  display: flex;
  gap: 1px;
  padding: 3px;
  border-radius: var(--radius-medium);
  background: var(--surface-raised);
  box-shadow: var(--shadow-paper);
  opacity: 0;
  transform: translateX(14px);
  visibility: hidden;
  transition:
    opacity var(--duration-quick),
    transform var(--duration-normal) var(--ease-out),
    visibility var(--duration-quick);
}

.row:hover .actions {
  opacity: 1;
  transform: none;
  visibility: visible;
}

.is-checking:hover .actions {
  visibility: hidden;
  opacity: 0;
}

.actions button {
  display: grid;
  width: 29px;
  height: 27px;
  place-items: center;
  border-radius: var(--radius-small);
  /* 选中行会把文字变量换成白色，这块小面板始终是浅底深字 */
  color: light-dark(#434b6b, #b1b8d2);
}

.actions button:hover {
  background: var(--surface-hover);
  color: light-dark(#0b1230, #ffffff);
}

.actions .star {
  color: light-dark(#e09400, #ffc548);
}

.actions .icon {
  transition: scale var(--duration-spring) var(--ease-spring);
}

.actions button:hover .icon {
  scale: 1.16;
}

.is-compact {
  align-items: center;
  padding-top: 0;
}

.is-compact .unread-flag {
  top: 19px;
  height: 22px;
}

.is-compact .line {
  height: 20px;
}

.is-compact .correspondent {
  font-size: 14px;
}

.is-compact .subject {
  font-size: 13px;
}
</style>
