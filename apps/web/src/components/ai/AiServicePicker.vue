<script setup lang="ts">
import { AI_SERVICE_CATALOG, type AiServiceDefinition, type AiServiceId, type AiServiceRegion } from '@volant/shared/ai';
import { AI_SERVICE_LIVERIES } from '../../constants/ai-service-liveries.ts';
import AiServiceFin from '../brand/AiServiceFin.vue';

/** 挑选 AI 服务。悬停时整张卡片换上那家的涂装 */
const emit = defineEmits<{ select: [serviceId: AiServiceId] }>();

const REGION_LABELS: ReadonlyArray<{ region: AiServiceRegion; label: string }> = [
  { region: 'mainland', label: '国内直连' },
  { region: 'overseas', label: '海外，可能需要代理' },
  { region: 'local', label: '在这台电脑上运行' },
  { region: 'custom', label: '其他' },
];

const GROUPS: ReadonlyArray<{ label: string; services: AiServiceDefinition[] }> = REGION_LABELS.map(({ region, label }) => ({
  label,
  services: AI_SERVICE_CATALOG.filter((service) => service.region === region),
}));
</script>

<template>
  <div class="picker">
    <section v-for="group in GROUPS" :key="group.label">
      <h3>{{ group.label }}</h3>
      <ul>
        <li v-for="service in group.services" :key="service.id">
          <button type="button" class="service" :style="{ '--service-body': AI_SERVICE_LIVERIES[service.id].body }" @click="emit('select', service.id)">
            <AiServiceFin :service-id="service.id" :width="54" />
            <span class="text">
              <strong class="truncate">{{ service.name }}</strong>
              <small class="truncate">{{ service.note }}</small>
            </span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  gap: 18px;
}

h3 {
  margin-bottom: 7px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 560;
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
  gap: 9px;
}

.service {
  position: relative;
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  height: 66px;
  padding: 0 14px 0 12px;
  overflow: hidden;
  border-radius: var(--radius-large);
  background: var(--surface-paper);
  box-shadow: inset 0 0 0 1px var(--line);
  isolation: isolate;
  transition: color var(--duration-normal);
}

/* 涂装从左侧斜着刷过来 */
.service::before {
  position: absolute;
  inset: 0 -22px;
  z-index: -1;
  background: var(--service-body);
  content: '';
  transform: translateX(-101%) skewX(var(--slant));
  transition: transform var(--duration-slow) var(--ease-out);
}

.service:hover,
.service:focus-visible {
  color: #ffffff;
}

.service:focus-visible {
  border-radius: var(--radius-large);
}

.service:hover::before,
.service:focus-visible::before {
  transform: translateX(0) skewX(var(--slant));
}

.service .fin {
  transition:
    translate var(--duration-spring) var(--ease-spring),
    rotate var(--duration-spring) var(--ease-spring);
}

/* 抬头起飞 */
.service:hover .fin {
  rotate: -7deg;
  translate: 2px -3px;
}

.service:active .fin {
  translate: 8px -8px;
}

.text {
  display: grid;
  min-width: 0;
}

strong {
  font: 850 16px/1.35 var(--font-display);
}

small {
  color: var(--text-tertiary);
  font-size: 12.5px;
  transition: color var(--duration-normal);
}

.service:hover small,
.service:focus-visible small {
  color: rgb(255 255 255 / 86%);
}
</style>
