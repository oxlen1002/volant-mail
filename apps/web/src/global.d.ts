import type { vTooltip } from './directives/tooltip.ts';

/** 让模板里的全局指令参与类型检查 */
declare module 'vue' {
  interface GlobalDirectives {
    vTooltip: typeof vTooltip;
  }
}

/** Vue 的类型声明尚未收录 popover 属性 */
declare module '@vue/runtime-dom' {
  interface HTMLAttributes {
    popover?: 'auto' | 'manual';
  }
}
