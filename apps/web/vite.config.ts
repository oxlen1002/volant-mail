import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

/** 本机服务的地址；开发时由 Vite 转发，保持同源，会话 Cookie 与正式环境行为一致 */
const SERVER_ORIGIN = 'http://127.0.0.1:27460';

export default defineConfig({
  // 全项目只用组合式 API，去掉选项式 API 的支持代码可以让首包更小
  plugins: [vue({ features: { optionsAPI: false } })],
  server: {
    host: '127.0.0.1',
    port: 27461,
    strictPort: true,
    proxy: {
      '/api': SERVER_ORIGIN,
      '/launch': SERVER_ORIGIN,
      '/oauth': SERVER_ORIGIN,
    },
  },
  build: {
    // 窗口由系统自带的 Edge/Chrome 打开，不需要兼容旧浏览器
    target: 'es2023',
    // 内联为 data: 地址的脚本与页面的内容安全策略冲突
    assetsInlineLimit: 0,
  },
});
