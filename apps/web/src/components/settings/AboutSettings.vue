<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import type { SystemInfoDto } from '@volant/shared/contracts';
import { storeToRefs } from 'pinia';
import { onMounted, ref } from 'vue';
import { describeFailure } from '../../api/http-client.ts';
import { useSystemStore } from '../../stores/system-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { formatBytes } from '../../utils/byte-format.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BrandMark from '../brand/BrandMark.vue';
import BrandWordmark from '../brand/BrandWordmark.vue';
import SettingRow from './SettingRow.vue';

const KEY_STORAGE_LABELS: Record<SystemInfoDto['keyStorage'], string> = {
  'system-keychain': '授权码使用 AES-256-GCM 加密，密钥由系统凭据管理器保管',
  'local-file': '授权码使用 AES-256-GCM 加密，密钥保存在数据目录的文件里',
};

const PRIVACY_NOTE = `没有账号体系，没有统计上报。${PRODUCT_NAME} 只与你添加的邮件服务器通信；加载邮件里的远程图片、使用 AI 总结与翻译，都要先经过你允许。`;

const system = useSystemStore();
const toasts = useToastStore();
const { info } = storeToRefs(system);
const isClearing = ref(false);

/** 缓存数量随收信变化，每次进来都重新统计 */
async function refresh(): Promise<void> {
  try {
    await system.load();
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  }
}

async function clearCache(): Promise<void> {
  isClearing.value = true;
  try {
    await system.clearBodyCache();
    toasts.success('正文、总结与译文的缓存已清除');
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  } finally {
    isClearing.value = false;
  }
}

async function copyDataDir(dataDir: string): Promise<void> {
  await navigator.clipboard.writeText(dataDir);
  toasts.success('已复制路径');
}

onMounted(refresh);
</script>

<template>
  <section>
    <header>
      <BrandMark :size="64" />
      <div>
        <h3><BrandWordmark :size="34" /></h3>
        <p v-if="info">版本 {{ info.version }}</p>
      </div>
    </header>
    <template v-if="info">
      <SettingRow label="邮件缓存" :description="`${info.cachedMessageCount.toLocaleString()} 封邮件、${info.cachedBodyCount.toLocaleString()} 份正文，共 ${formatBytes(info.databaseBytes)}`">
        <BaseButton size="small" :is-loading="isClearing" :disabled="info.cachedBodyCount === 0" @click="clearCache">清除正文缓存</BaseButton>
      </SettingRow>
      <SettingRow label="数据位置" :description="info.dataDir">
        <BaseIconButton icon="copy-simple" label="复制路径" @click="copyDataDir(info.dataDir)" />
      </SettingRow>
      <SettingRow label="凭据保护" :description="KEY_STORAGE_LABELS[info.keyStorage]" />
      <SettingRow label="隐私" :description="PRIVACY_NOTE" />
    </template>
  </section>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 18px 0 22px;
}

header p {
  color: var(--text-secondary);
}
</style>
