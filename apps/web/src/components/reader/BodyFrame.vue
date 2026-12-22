<script setup lang="ts">
import type { MessageDetailDto } from '@volant/shared/contracts';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { getAttachmentUrl } from '../../api/message-api.ts';
import { forwardKeydown } from '../../composables/use-shortcuts.ts';
import { inspectLink, type LinkInspection } from '../../utils/link-safety.ts';
import { buildMailDocument, renderMail, type MailAppearance, type RenderedMail } from '../../utils/mail-html.ts';

/** 内容比窗口宽时按比例缩小；缩得太小会看不清，低于该比例改为横向滚动 */
const MIN_ZOOM = 0.55;
/** 少数邮件的高度依赖 iframe 自身高度，会一直增长；连续增长过多次就停下 */
const MAX_CONSECUTIVE_GROWTH = 40;

const { message, areRemoteImagesAllowed, isDark, keepsOriginalColors, fontSize } = defineProps<{
  message: MessageDetailDto;
  areRemoteImagesAllowed: boolean;
  isDark: boolean;
  keepsOriginalColors: boolean;
  fontSize: number;
}>();
const emit = defineEmits<{
  rendered: [mail: RenderedMail];
  /** 正文文档可以操作了；切换深浅色、字号或显示图片之后会重新触发 */
  ready: [frameDocument: Document];
  foldOpened: [fold: Element];
  openLink: [link: LinkInspection];
  composeTo: [addressText: string];
}>();

const frame = useTemplateRef<HTMLIFrameElement>('frame');
const height = ref(0);
const hoveredLink = ref<LinkInspection | null>(null);
/** 正文排好版、量出高度之后再显现，避免先看到一截再跳到完整高度 */
const isReady = ref(false);
let contentObserver: ResizeObserver | null = null;
let frameObserver: ResizeObserver | null = null;
let growthCount = 0;

const appearance = computed<MailAppearance>(() => {
  if (!isDark) {
    return 'light';
  }
  return keepsOriginalColors ? 'original' : 'dark';
});
const mail = computed(() =>
  renderMail({
    bodyHtml: message.bodyHtml,
    bodyText: message.bodyText,
    allowRemoteImages: areRemoteImagesAllowed,
    pageOrigin: location.origin,
    resolveInlineImage: (contentId) => {
      const attachment = message.attachments.find((candidate) => candidate.contentId === contentId);
      return attachment ? getAttachmentUrl(message.id, attachment.id) : null;
    },
    isDark: appearance.value === 'dark',
  }),
);
const documentHtml = computed(() =>
  buildMailDocument({
    mail: mail.value,
    appearance: appearance.value,
    fontSize,
    allowRemoteImages: areRemoteImagesAllowed,
    pageOrigin: location.origin,
  }),
);

watch(mail, (renderedMail) => emit('rendered', renderedMail), { immediate: true });

// ---------- 尺寸 ----------

function updateHeight(): void {
  const root = frame.value?.contentDocument?.documentElement;
  if (!root) {
    return;
  }
  const nextHeight = Math.ceil(root.getBoundingClientRect().height);
  growthCount = nextHeight > height.value ? growthCount + 1 : 0;
  if (growthCount < MAX_CONSECUTIVE_GROWTH) {
    height.value = nextHeight;
  }
}

function fitWidth(): void {
  const frameDocument = frame.value?.contentDocument;
  if (!frameDocument?.body) {
    return;
  }
  growthCount = 0;
  frameDocument.body.style.zoom = '1';
  const { clientWidth, scrollWidth } = frameDocument.documentElement;
  if (scrollWidth > clientWidth + 1) {
    frameDocument.body.style.zoom = String(Math.max(MIN_ZOOM, clientWidth / scrollWidth));
  }
  updateHeight();
}

// ---------- 链接 ----------

/** 事件来自另一个文档，不能用 instanceof 判断类型 */
function findLink(event: Event): HTMLAnchorElement | null {
  return (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]') ?? null;
}

function scrollToAnchor(anchorName: string): void {
  const frameDocument = frame.value?.contentDocument;
  const name = decodeURIComponent(anchorName);
  const target = frameDocument?.getElementById(name) ?? frameDocument?.getElementsByName(name)[0];
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function handleClick(event: MouseEvent): void {
  const link = findLink(event);
  if (!link) {
    return;
  }
  event.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (href.startsWith('#')) {
    scrollToAnchor(href.slice(1));
  } else if (/^mailto:/i.test(href)) {
    emit('composeTo', href.slice('mailto:'.length).split('?')[0] ?? '');
  } else {
    const inspection = inspectLink(href, link.textContent ?? '');
    if (inspection) {
      emit('openLink', inspection);
    }
  }
}

function handleHover(event: Event): void {
  const link = findLink(event);
  hoveredLink.value = link ? inspectLink(link.getAttribute('href') ?? '', link.textContent ?? '') : null;
}

// ---------- 装载 ----------

function handleFoldToggle(event: Event): void {
  const fold = event.target as HTMLDetailsElement;
  if (fold.open) {
    emit('foldOpened', fold);
  }
}

function handleLoad(): void {
  const frameDocument = frame.value?.contentDocument;
  if (!frameDocument?.documentElement) {
    return;
  }
  hoveredLink.value = null;
  frameDocument.addEventListener('click', handleClick);
  frameDocument.addEventListener('auxclick', handleClick);
  frameDocument.addEventListener('mouseover', handleHover);
  frameDocument.addEventListener('mouseleave', () => (hoveredLink.value = null));
  frameDocument.addEventListener('keydown', forwardKeydown);
  // toggle 事件不冒泡
  frameDocument.addEventListener('toggle', handleFoldToggle, { capture: true });
  contentObserver?.disconnect();
  contentObserver = new ResizeObserver(updateHeight);
  contentObserver.observe(frameDocument.documentElement);
  fitWidth();
  isReady.value = true;
  emit('ready', frameDocument);
}

onMounted(() => {
  let frameWidth = 0;
  frameObserver = new ResizeObserver(([entry]) => {
    const width = Math.round(entry?.contentRect.width ?? 0);
    if (width !== frameWidth) {
      frameWidth = width;
      fitWidth();
    }
  });
  if (frame.value) {
    frameObserver.observe(frame.value);
  }
});
onBeforeUnmount(() => {
  contentObserver?.disconnect();
  frameObserver?.disconnect();
});
</script>

<template>
  <div class="body-frame" :class="{ 'is-ready': isReady }">
    <!-- 沙盒不含 allow-scripts：正文里的任何脚本都无法运行，点击由外层页面接管 -->
    <iframe
      ref="frame"
      sandbox="allow-same-origin"
      title="邮件正文"
      referrerpolicy="no-referrer"
      :class="`is-${appearance}`"
      :srcdoc="documentHtml"
      :style="{ height: `${height}px` }"
      @load="handleLoad"
    />
    <div v-if="hoveredLink" class="link-target" :class="{ 'is-suspicious': hoveredLink.claimedHost }">
      <strong>{{ hoveredLink.host }}</strong>
      <span class="truncate">{{ hoveredLink.claimedHost ? `与文字中的 ${hoveredLink.claimedHost} 不一致` : hoveredLink.url }}</span>
    </div>
  </div>
</template>

<style scoped>
.body-frame {
  opacity: 0;
}

.body-frame.is-ready {
  opacity: 1;
  transition: opacity var(--duration-normal);
}

iframe {
  display: block;
  width: 100%;
  border: 0;
  background: transparent;
  /* 与正文文档的配色方案一致时，浏览器才会保留透明背景 */
  color-scheme: light;
}

iframe.is-dark {
  color-scheme: dark;
}

iframe.is-original {
  border-radius: var(--radius-medium);
}

.link-target {
  position: fixed;
  bottom: 12px;
  left: auto;
  z-index: 10;
  display: flex;
  gap: 10px;
  max-width: min(560px, 60vw);
  padding: 5px 11px;
  border-radius: var(--radius-small);
  background: var(--surface-bubble);
  color: var(--text-on-bubble);
  font-size: 12.5px;
  pointer-events: none;
}

.link-target span {
  opacity: 0.75;
}

.link-target.is-suspicious {
  background: light-dark(#a3241b, #ffb4a8);
}

.link-target.is-suspicious span {
  opacity: 1;
}
</style>
