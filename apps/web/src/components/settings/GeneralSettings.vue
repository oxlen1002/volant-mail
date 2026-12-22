<script setup lang="ts">
import type { Preferences } from '@volant/shared/contracts';
import { ref } from 'vue';
import { useNotificationSetting } from '../../composables/use-notification-setting.ts';
import { usePreferenceField } from '../../composables/use-preference-field.ts';
import { useSystemStore } from '../../stores/system-store.ts';
import BaseSegmentedControl, { type SegmentOption } from '../base/BaseSegmentedControl.vue';
import BaseSelect from '../base/BaseSelect.vue';
import BaseSlider from '../base/BaseSlider.vue';
import BaseSwitch from '../base/BaseSwitch.vue';
import SettingRow from './SettingRow.vue';

const MIN_FONT_SIZE = 13;
const MAX_FONT_SIZE = 22;

const THEME_OPTIONS: ReadonlyArray<SegmentOption<Preferences['theme']>> = [
  { value: 'system', label: '跟随系统', icon: 'circle-half' },
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
];
const MOTION_OPTIONS: ReadonlyArray<SegmentOption<Preferences['motion']>> = [
  { value: 'system', label: '跟随系统' },
  { value: 'full', label: '完整' },
  { value: 'reduced', label: '精简' },
];
const DENSITY_OPTIONS: ReadonlyArray<SegmentOption<Preferences['density']>> = [
  { value: 'comfortable', label: '舒展' },
  { value: 'compact', label: '紧凑' },
];
const REMOTE_IMAGE_OPTIONS: ReadonlyArray<SegmentOption<Preferences['remoteImages']>> = [
  { value: 'ask', label: '逐封询问' },
  { value: 'always', label: '总是显示' },
];
const MARK_READ_OPTIONS: ReadonlyArray<{ value: Preferences['markReadDelayMs']; label: string }> = [
  { value: 0, label: '打开就标为已读' },
  { value: 2000, label: '停留 2 秒后' },
  { value: 5000, label: '停留 5 秒后' },
  { value: -1, label: '不自动标记' },
];
const UNDO_SEND_OPTIONS: ReadonlyArray<{ value: Preferences['undoSendSeconds']; label: string }> = [
  { value: 0, label: '立即寄出' },
  { value: 5, label: '5 秒' },
  { value: 10, label: '10 秒' },
  { value: 20, label: '20 秒' },
];

const system = useSystemStore();
const theme = usePreferenceField('theme');
const motion = usePreferenceField('motion');
const density = usePreferenceField('density');
const readerFontSize = usePreferenceField('readerFontSize');
const remoteImages = usePreferenceField('remoteImages');
const markReadDelayMs = usePreferenceField('markReadDelayMs');
const undoSendSeconds = usePreferenceField('undoSendSeconds');
const runsInBackground = usePreferenceField('runsInBackground');
const launchesAtLogin = usePreferenceField('launchesAtLogin');
const { isOn: areNotificationsOn, isAvailable: areNotificationsAvailable, hint: notificationHint } = useNotificationSetting();

/** 拖动时只更新预览，松手才保存 */
const previewFontSize = ref(readerFontSize.value);
</script>

<template>
  <section>
    <SettingRow label="外观">
      <BaseSegmentedControl v-model="theme" label="外观" :options="THEME_OPTIONS" />
    </SettingRow>
    <SettingRow label="动画效果" description="翻信、寄出、换装这些动画。精简后界面直接切换到结果，不再播放过程">
      <BaseSegmentedControl v-model="motion" label="动画效果" :options="MOTION_OPTIONS" />
    </SettingRow>
    <SettingRow label="列表密度" description="紧凑模式隐藏摘要，一屏能看到更多邮件">
      <BaseSegmentedControl v-model="density" label="列表密度" :options="DENSITY_OPTIONS" />
    </SettingRow>
    <SettingRow label="正文字号">
      <template #description>
        <span class="font-preview" :style="{ fontSize: `${previewFontSize}px` }">见字如面，展信舒颜。{{ previewFontSize }}px</span>
      </template>
      <BaseSlider v-model="previewFontSize" label="正文字号" :min="MIN_FONT_SIZE" :max="MAX_FONT_SIZE" @commit="readerFontSize = $event" />
    </SettingRow>
    <SettingRow label="远程图片" description="加载远程图片会让发件人知道你何时、在哪里打开了邮件">
      <BaseSegmentedControl v-model="remoteImages" label="远程图片" :options="REMOTE_IMAGE_OPTIONS" />
    </SettingRow>
    <SettingRow label="自动标为已读">
      <BaseSelect v-model="markReadDelayMs" label="自动标为已读" :options="MARK_READ_OPTIONS" />
    </SettingRow>
    <SettingRow label="撤回时间" description="点击寄出后先等一会儿，期间随时可以撤回">
      <BaseSelect v-model="undoSendSeconds" label="撤回时间" :options="UNDO_SEND_OPTIONS" />
    </SettingRow>
    <SettingRow label="新邮件通知" :description="notificationHint">
      <BaseSwitch v-model="areNotificationsOn" label="新邮件通知" :disabled="!areNotificationsAvailable" />
    </SettingRow>
    <template v-if="system.hasDesktopHost">
      <SettingRow label="后台收信" description="关闭窗口后继续收信，点任务栏右侧的图标可以重新打开。关掉这一项，关闭窗口就会退出程序">
        <BaseSwitch v-model="runsInBackground" label="后台收信" />
      </SettingRow>
      <SettingRow label="开机时自动启动" description="登录 Windows 后直接在后台收信，不弹出窗口">
        <BaseSwitch v-model="launchesAtLogin" label="开机时自动启动" />
      </SettingRow>
    </template>
  </section>
</template>

<style scoped>
.font-preview {
  display: block;
  height: 34px;
  color: var(--text-primary);
  line-height: 34px;
}
</style>
