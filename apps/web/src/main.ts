import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { vTooltip } from './directives/tooltip.ts';
import { router } from './router/index.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/rich-text.css';
import { installRichTextColors } from './utils/rich-text-colors.ts';

installRichTextColors();
createApp(App).use(createPinia()).use(router).directive('tooltip', vTooltip).mount('#app');
