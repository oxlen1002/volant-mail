// 在样式首次绘制前套用上次选择的主题与动画偏好；键名与 use-theme.ts、use-motion.ts 保持一致
const storedTheme = localStorage.getItem('volant-theme');
if (storedTheme === 'light' || storedTheme === 'dark') {
  document.documentElement.dataset.theme = storedTheme;
}
const storedMotion = localStorage.getItem('volant-motion');
const isMotionReduced = storedMotion === 'reduced' || (storedMotion !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches);
document.documentElement.dataset.motion = isMotionReduced ? 'reduced' : 'full';
