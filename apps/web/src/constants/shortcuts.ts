export interface ShortcutDescription {
  keys: readonly string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  shortcuts: readonly ShortcutDescription[];
}

const isApplePlatform = /Mac|iPhone|iPad/.test(navigator.platform);

export const MODIFIER_LABEL = isApplePlatform ? '⌘' : 'Ctrl';

/** 设置页与帮助面板展示的快捷键一览；实际绑定在各界面里 */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: '浏览',
    shortcuts: [
      { keys: ['J', '↓'], label: '下一封' },
      { keys: ['K', '↑'], label: '上一封' },
      { keys: ['/'], label: '搜索邮件' },
      { keys: [`${MODIFIER_LABEL} K`], label: '打开命令面板' },
      { keys: ['Esc'], label: '取消多选或关闭搜索' },
    ],
  },
  {
    title: '处理邮件',
    shortcuts: [
      { keys: ['E'], label: '归档' },
      { keys: ['#', 'Delete'], label: '删除' },
      { keys: ['S'], label: '加上或取消星标' },
      { keys: ['U'], label: '标为已读或未读' },
      { keys: ['X'], label: '勾选当前邮件' },
      { keys: [`${MODIFIER_LABEL} A`], label: '勾选列表中的全部邮件' },
    ],
  },
  {
    title: 'AI 助手',
    shortcuts: [
      { keys: ['M'], label: '总结这封邮件，再按收起' },
      { keys: ['T'], label: '翻译，再按切换原文与译文' },
    ],
  },
  {
    title: '写信',
    shortcuts: [
      { keys: ['C'], label: '写新邮件' },
      { keys: ['R'], label: '回复' },
      { keys: ['A'], label: '回复全部' },
      { keys: ['F'], label: '转发' },
      { keys: [`${MODIFIER_LABEL} Enter`], label: '寄出' },
    ],
  },
];
