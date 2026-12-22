import type { Preferences } from '@volant/shared/contracts';
import { computed, type ComputedRef } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import { describeFailure } from '../api/http-client.ts';
import type { IconName } from '../constants/icons.ts';
import { ALL_MAIL_VIEW, getFolderIcon, MAIL_VIEWS } from '../constants/mail-views.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';
import { useToastStore } from '../stores/toast-store.ts';
import { useAiActions } from './use-ai-actions.ts';

export interface Command {
  id: string;
  label: string;
  /** 显示在右侧的补充说明，例如快捷键或所属账户 */
  hint?: string;
  icon: IconName;
  /** 额外的搜索词：英文名与拼音首字母 */
  keywords: string;
  run: () => void;
}

const VIEW_KEYWORDS: Record<string, string> = {
  inbox: 'inbox sjx',
  unread: 'unread wd',
  starred: 'starred xb',
  drafts: 'drafts cg',
  sent: 'sent yfs',
  archive: 'archive gd',
  junk: 'junk spam ljyj',
  trash: 'trash ysc',
  'all-mail': 'all qbyj',
};

const THEME_COMMANDS: ReadonlyArray<{ theme: Preferences['theme']; label: string; icon: IconName; keywords: string }> = [
  { theme: 'light', label: '切换到浅色外观', icon: 'sun', keywords: 'light theme qs' },
  { theme: 'dark', label: '切换到深色外观', icon: 'moon', keywords: 'dark theme ss' },
  { theme: 'system', label: '外观跟随系统', icon: 'circle-half', keywords: 'system theme gsxt' },
];

/** 命令面板里可以执行的动作与可以前往的位置 */
export function useCommands(): { actions: ComputedRef<Command[]>; places: ComputedRef<Command[]> } {
  const router = useRouter();
  const accounts = useAccountStore();
  const composer = useComposerStore();
  const folders = useFolderStore();
  const preferences = usePreferenceStore();
  const reader = useReaderStore();
  const toasts = useToastStore();
  const { toggleSummary, toggleTranslation } = useAiActions();

  const goTo = (location: RouteLocationRaw) => (): void => void router.push(location);

  /** 只在正在读信时才有意义的命令 */
  const readerActions = computed<Command[]>(() =>
    reader.messageId === null
      ? []
      : [
          { id: 'summarize', label: '用 AI 总结这封邮件', hint: 'M', icon: 'sparkle', keywords: 'summarize summary zj', run: toggleSummary },
          { id: 'translate', label: '用 AI 翻译这封邮件', hint: 'T', icon: 'translate', keywords: 'translate fy', run: toggleTranslation },
        ],
  );

  const actions = computed<Command[]>(() => [
    { id: 'compose', label: '写新邮件', hint: 'C', icon: 'note-pencil', keywords: 'compose new write xyj', run: () => void composer.openNew() },
    ...readerActions.value,
    { id: 'synchronize', label: '立即收取所有账户', icon: 'arrows-clockwise', keywords: 'sync refresh sq', run: () => void accounts.synchronizeAll() },
    { id: 'add-account', label: '添加邮箱', icon: 'user-plus', keywords: 'add account tjyx', run: goTo({ name: 'setup' }) },
    ...THEME_COMMANDS.filter(({ theme }) => theme !== preferences.preferences.theme).map(({ theme, ...command }) => ({
      ...command,
      id: `theme-${theme}`,
      run: () => {
        preferences.update({ theme }).catch((error: unknown) => toasts.danger(describeFailure(error).message));
      },
    })),
    { id: 'settings', label: '打开设置', icon: 'gear-six', keywords: 'settings preferences sz', run: goTo({ name: 'settings' }) },
    { id: 'ai-settings', label: '设置 AI 助手', icon: 'sparkle', keywords: 'ai settings api key model sz 总结 翻译', run: goTo({ name: 'settings', params: { section: 'ai' } }) },
    { id: 'shortcuts', label: '查看快捷键', icon: 'keyboard', keywords: 'keyboard shortcuts kjj', run: goTo({ name: 'settings', params: { section: 'shortcuts' } }) },
  ]);

  const places = computed<Command[]>(() => [
    ...[...MAIL_VIEWS, ALL_MAIL_VIEW].map((view) => ({
      id: `view-${view.scope}`,
      label: view.label,
      icon: view.icon,
      keywords: VIEW_KEYWORDS[view.scope] ?? '',
      run: goTo({ name: 'mail', params: { scope: view.scope } }),
    })),
    ...accounts.accounts.map((account) => ({
      id: `account-${account.id}`,
      label: account.email,
      hint: '收件箱',
      icon: 'tray' as const,
      keywords: account.displayName,
      run: goTo({ name: 'mail', params: { scope: 'inbox' }, query: { account: account.id } }),
    })),
    // 系统文件夹已经由上面的视图覆盖，这里只列用户自己建的
    ...folders.folders
      .filter(({ role }) => role === null)
      .map((folder) => ({
        id: `folder-${folder.id}`,
        label: folder.name,
        hint: accounts.accountById.get(folder.accountId)?.email ?? '',
        icon: getFolderIcon(folder.role),
        keywords: folder.path,
        run: goTo({ name: 'folder', params: { folderId: folder.id } }),
      })),
  ]);

  return { actions, places };
}
