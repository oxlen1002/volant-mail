<script setup lang="ts">
import type { ContactDto, MailAddress } from '@volant/shared/contracts';
import { getDisplayName, isSameAddress } from '@volant/shared/mail-address';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef } from 'vue';
import { draftApi } from '../../api/draft-api.ts';
import { formatAddress, isValidAddress, parseAddressList } from '../../utils/mail-address.ts';
import { createDebouncer } from '../../utils/schedule.ts';
import BaseIcon from '../base/BaseIcon.vue';
import SenderSeal from '../brand/SenderSeal.vue';

const SUGGEST_DELAY_MS = 120;
const COMMIT_KEYS = new Set([',', ';', '，', '；']);

const recipients = defineModel<MailAddress[]>({ required: true });
const { isAutofocused = false } = defineProps<{ label: string; isAutofocused?: boolean }>();

const input = useTemplateRef<HTMLInputElement>('input');
const text = ref('');
const suggestions = shallowRef<ContactDto[]>([]);
const activeIndex = ref(0);
const listId = useId();
let suggestController = new AbortController();

const isSuggesting = computed(() => suggestions.value.length > 0);

const suggester = createDebouncer(SUGGEST_DELAY_MS, () => void loadSuggestions());

async function loadSuggestions(): Promise<void> {
  suggestController.abort();
  suggestController = new AbortController();
  const keyword = text.value.trim();
  if (!keyword) {
    suggestions.value = [];
    return;
  }
  try {
    const contacts = await draftApi.suggestContacts(keyword, suggestController.signal);
    if (text.value.trim() === keyword) {
      suggestions.value = contacts.filter(({ address }) => !recipients.value.some((recipient) => isSameAddress(recipient.address, address)));
      activeIndex.value = 0;
    }
  } catch {
    // 联想只是辅助，取不到时照常手动输入
  }
}

function closeSuggestions(): void {
  suggester.cancel();
  suggestController.abort();
  suggestions.value = [];
}

function addRecipients(addresses: readonly MailAddress[]): void {
  const newRecipients = addresses.filter(
    ({ address }, index) =>
      !recipients.value.some((recipient) => isSameAddress(recipient.address, address)) &&
      addresses.findIndex((other) => isSameAddress(other.address, address)) === index,
  );
  if (newRecipients.length > 0) {
    recipients.value = [...recipients.value, ...newRecipients];
  }
  text.value = '';
  closeSuggestions();
}

function commitText(): void {
  if (text.value.trim()) {
    addRecipients(parseAddressList(text.value));
  }
}

function acceptSuggestion(contact: ContactDto): void {
  addRecipients([{ name: contact.name, address: contact.address }]);
  input.value?.focus();
}

function removeRecipient(index: number): void {
  recipients.value = recipients.value.filter((_, position) => position !== index);
  input.value?.focus();
}

/** 双击已填的收件人可以改写 */
function editRecipient(recipient: MailAddress, index: number): void {
  commitText();
  removeRecipient(index);
  text.value = formatAddress(recipient);
}

function handleInput(): void {
  suggester.trigger();
}

function handlePaste(event: ClipboardEvent): void {
  const pastedText = event.clipboardData?.getData('text/plain') ?? '';
  const addresses = parseAddressList(pastedText);
  // 只粘贴了一小段文字时按普通输入处理，方便继续修改
  if (addresses.length > 1 || addresses.some(({ address }) => isValidAddress(address))) {
    event.preventDefault();
    addRecipients(addresses);
  }
}

function moveActive(step: 1 | -1): void {
  const count = suggestions.value.length;
  activeIndex.value = (activeIndex.value + step + count) % count;
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.isComposing) {
    return;
  }
  const activeSuggestion = suggestions.value[activeIndex.value];
  if (isSuggesting.value && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    moveActive(event.key === 'ArrowDown' ? 1 : -1);
  } else if (event.key === 'Escape' && isSuggesting.value) {
    event.stopPropagation();
    closeSuggestions();
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    if (activeSuggestion) {
      event.preventDefault();
      acceptSuggestion(activeSuggestion);
    } else if (text.value.trim()) {
      event.preventDefault();
      commitText();
    }
  } else if (COMMIT_KEYS.has(event.key) && text.value.trim()) {
    event.preventDefault();
    commitText();
  } else if (event.key === 'Backspace' && text.value === '' && recipients.value.length > 0) {
    recipients.value = recipients.value.slice(0, -1);
  }
}

function handleBlur(): void {
  commitText();
  closeSuggestions();
}

onMounted(() => {
  if (isAutofocused) {
    input.value?.focus();
  }
});
onBeforeUnmount(closeSuggestions);

defineExpose({ focus: () => input.value?.focus(), commit: commitText });
</script>

<template>
  <div class="recipient-field" @click.self="input?.focus()">
    <span class="label">{{ label }}</span>
    <div class="entries" @click.self="input?.focus()">
      <span
        v-for="(recipient, index) in recipients"
        :key="recipient.address"
        class="chip"
        :class="{ 'is-invalid': !isValidAddress(recipient.address) }"
        :title="formatAddress(recipient)"
        @dblclick="editRecipient(recipient, index)"
      >
        <span class="truncate">{{ getDisplayName(recipient) }}</span>
        <button type="button" tabindex="-1" :aria-label="`移除 ${getDisplayName(recipient)}`" @click="removeRecipient(index)">
          <BaseIcon name="x" :size="11" />
        </button>
      </span>
      <input
        ref="input"
        v-model="text"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        :aria-label="label"
        :aria-expanded="isSuggesting"
        :aria-controls="listId"
        @input="handleInput"
        @keydown="handleKeydown"
        @paste="handlePaste"
        @blur="handleBlur"
      />
    </div>
    <slot />
    <ul v-if="isSuggesting" :id="listId" class="suggestions" role="listbox">
      <li
        v-for="(contact, index) in suggestions"
        :key="contact.address"
        role="option"
        :aria-selected="index === activeIndex"
        :class="{ 'is-active': index === activeIndex }"
        @mousedown.prevent="acceptSuggestion(contact)"
        @mousemove="activeIndex = index"
      >
        <SenderSeal :name="contact.name" :address="contact.address" :size="28" />
        <span class="contact-name truncate">{{ contact.name || contact.address }}</span>
        <span v-if="contact.name" class="contact-address truncate">{{ contact.address }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.recipient-field {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-height: 38px;
  padding: 5px 0;
  border-bottom: 1px solid var(--line-soft);
}

.label {
  flex: none;
  min-width: 44px;
  color: var(--text-tertiary);
  font-size: 13px;
  line-height: 28px;
}

.entries {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
  max-height: 124px;
  overflow: auto;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  height: 27px;
  padding: 0 4px 0 10px;
  border-radius: 14px;
  background: var(--accent-wash);
  color: var(--accent-strong);
  font-size: 13px;
  font-weight: 560;
  cursor: default;
  animation: chip-pop var(--duration-slow) var(--ease-spring);
}

@keyframes chip-pop {
  from {
    opacity: 0;
    transform: scale(0.6) translateY(6px);
  }
}

.chip button {
  display: grid;
  flex: none;
  width: 18px;
  height: 18px;
  place-items: center;
  border-radius: 50%;
  opacity: 0.6;
}

.chip button:hover {
  background: var(--surface-pressed);
  opacity: 1;
}

.is-invalid {
  background: var(--danger-wash);
  color: var(--danger);
}

input {
  flex: 1;
  min-width: 120px;
  height: 27px;
  padding: 0 2px;
  border: 0;
  background: none;
}

input:focus-visible {
  box-shadow: none;
}

.suggestions {
  position: absolute;
  top: calc(100% + 4px);
  left: 44px;
  z-index: 6;
  width: min(380px, calc(100% - 44px));
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-overlay);
  transform-origin: 30% 0;
  animation: suggestions-appear var(--duration-normal) var(--ease-out);
}

@keyframes suggestions-appear {
  from {
    opacity: 0;
    transform: translateY(-8px) scale(0.97);
  }
}

.suggestions li {
  display: grid;
  grid-template-columns: 28px 1fr;
  align-items: center;
  column-gap: 10px;
  padding: 5px 8px;
  border-radius: 7px;
  cursor: default;
}

.suggestions li.is-active {
  background: var(--surface-hover);
}

.suggestions .seal {
  grid-row: span 2;
}

.contact-name {
  font-size: 13.5px;
  line-height: 1.4;
}

.contact-name:last-child {
  grid-row: span 2;
}

.contact-address {
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.4;
}
</style>
