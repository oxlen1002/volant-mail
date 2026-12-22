import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { isUnifiedScope } from '../constants/mail-views.ts';
import MailView from '../views/MailView.vue';
import { recallMailbox, rememberMailbox } from './last-mailbox.ts';

export const DEFAULT_ROUTE = { name: 'mail', params: { scope: 'inbox' } };

const routes: RouteRecordRaw[] = [
  { path: '/', redirect: () => recallMailbox() ?? DEFAULT_ROUTE },
  { path: '/mail/folder/:folderId(\\d+)', name: 'folder', component: MailView },
  {
    path: '/mail/:scope',
    name: 'mail',
    component: MailView,
    beforeEnter: ({ params }) => (isUnifiedScope(String(params.scope)) ? true : DEFAULT_ROUTE),
  },
  // 接入与设置不常打开，拆成独立的包，让收件箱启动更快
  { path: '/setup', name: 'setup', component: () => import('../views/SetupView.vue') },
  { path: '/settings/:section?', name: 'settings', component: () => import('../views/SettingsView.vue') },
  { path: '/:unknownPath(.*)*', redirect: DEFAULT_ROUTE },
];

export const router = createRouter({ history: createWebHistory(), routes });
router.afterEach((route) => rememberMailbox(route));
