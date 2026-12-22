import { defineLazyComponent } from '../utils/lazy-component.ts';

/** 需要时才加载的界面，按最可能先用到的顺序预取 */
export const ComposerWindow = defineLazyComponent(() => import('./composer/ComposerWindow.vue'));
export const CommandPalette = defineLazyComponent(() => import('./overlay/CommandPalette.vue'));
export const AttachmentPreview = defineLazyComponent(() => import('./reader/AttachmentPreview.vue'));
export const AiSetupDialog = defineLazyComponent(() => import('./ai/AiSetupDialog.vue'));
