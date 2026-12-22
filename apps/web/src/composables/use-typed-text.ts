import { onBeforeUnmount, readonly, ref, watch, type Ref } from 'vue';
import { useMotion } from './use-motion.ts';

/** 每帧写出积压文字的这个比例：积压越多写得越快，永远追得上，又不会一下子全部冒出来 */
const CATCH_UP_SHARE = 0.06;

/** 模型的文字一股一股地到达，改成匀速逐字写出。组件出现时已有的文字直接显示，不重复播放 */
export function useTypedText(getText: () => string): Readonly<Ref<string>> {
  const { isMotionReduced } = useMotion();
  const typedText = ref(getText());
  let frame = 0;

  function writeNext(): void {
    const text = getText();
    const pendingLength = text.length - typedText.value.length;
    typedText.value = text.slice(0, typedText.value.length + Math.ceil(pendingLength * CATCH_UP_SHARE));
    frame = typedText.value.length < text.length ? requestAnimationFrame(writeNext) : 0;
  }

  watch(getText, (text) => {
    // 重新生成时内容从头开始
    if (!text.startsWith(typedText.value)) {
      typedText.value = '';
    }
    if (isMotionReduced.value) {
      typedText.value = text;
    } else if (frame === 0 && typedText.value.length < text.length) {
      frame = requestAnimationFrame(writeNext);
    }
  });
  onBeforeUnmount(() => cancelAnimationFrame(frame));

  return readonly(typedText);
}
