import Squire from 'squire-rte';
import { reactive, readonly } from 'vue';
import { QUOTE_SELECTOR, SIGNATURE_SELECTOR, sanitizeToFragment } from '../utils/editor-html.ts';

export type TextAlignment = 'left' | 'center' | 'right';

export interface FormatState {
  isBold: boolean;
  isItalic: boolean;
  isUnderlined: boolean;
  isStruck: boolean;
  isLink: boolean;
  isQuoted: boolean;
  listType: 'bullet' | 'number' | null;
  fontSize: string;
}

interface MountOptions {
  html: string;
  onChange: () => void;
  onPasteImages: (files: File[]) => void;
  /** 粘贴的内容里可能带有不能直接寄出的图片，交给写信窗转成附件 */
  onPasted: () => void;
}

const EMPTY_FORMAT: FormatState = {
  isBold: false,
  isItalic: false,
  isUnderlined: false,
  isStruck: false,
  isLink: false,
  isQuoted: false,
  listType: null,
  fontSize: '',
};

function toImageFiles(clipboardData: DataTransfer): File[] {
  return [...clipboardData.items].flatMap((item) => {
    const file = item.type.startsWith('image/') ? item.getAsFile() : null;
    return file ? [file] : [];
  });
}

function toAbsoluteUrl(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    return url;
  }
  return url.includes('@') && !url.includes('/') ? `mailto:${url}` : `https://${url}`;
}

/** 对富文本编辑器的封装：把命令式的编辑器变成响应式的格式状态与一组语义化命令 */
export function useRichText() {
  const format = reactive<FormatState>({ ...EMPTY_FORMAT });
  let editor: Squire | null = null;

  function refreshFormat(): void {
    if (!editor) {
      return;
    }
    const path = editor.getPath();
    // 选中一段文字时路径为“(selection)”，此时只能逐项查询
    const isInside = (tag: string): boolean => path.includes(`${tag}>`) || path.endsWith(tag) || (editor?.hasFormat(tag) ?? false);
    Object.assign(format, {
      isBold: editor.hasFormat('B'),
      isItalic: editor.hasFormat('I'),
      isUnderlined: editor.hasFormat('U'),
      isStruck: editor.hasFormat('S'),
      isLink: editor.hasFormat('A'),
      isQuoted: isInside('BLOCKQUOTE'),
      listType: isInside('UL') ? 'bullet' : isInside('OL') ? 'number' : null,
      fontSize: editor.getFontInfo().fontSize ?? '',
    } satisfies FormatState);
  }

  function mount(root: HTMLElement, { html, onChange, onPasteImages, onPasted }: MountOptions): void {
    editor = new Squire(root, {
      blockTag: 'DIV',
      sanitizeToDOMFragment: (content) => sanitizeToFragment(content),
      didError: (error) => console.error(error),
    });
    editor.setHTML(html);
    editor.moveCursorToStart();
    editor.addEventListener('pathChange', refreshFormat);
    editor.addEventListener('select', refreshFormat);
    editor.addEventListener('input', () => {
      refreshFormat();
      onChange();
    });
    editor.addEventListener('pasteImage', (event) => {
      const { clipboardData } = (event as CustomEvent<{ clipboardData: DataTransfer }>).detail;
      onPasteImages(toImageFiles(clipboardData));
    });
    editor.addEventListener('willPaste', () => queueMicrotask(onPasted));
  }

  function destroy(): void {
    editor?.destroy();
    editor = null;
  }

  function run(command: (activeEditor: Squire) => void): void {
    if (editor) {
      command(editor);
      editor.focus();
      refreshFormat();
    }
  }

  function toggleList(type: 'bullet' | 'number'): void {
    run((activeEditor) => {
      if (format.listType === type) {
        activeEditor.removeList();
      } else if (type === 'bullet') {
        activeEditor.makeUnorderedList();
      } else {
        activeEditor.makeOrderedList();
      }
    });
  }

  /** 选中了文字时给文字加链接，否则直接插入网址 */
  function insertLink(url: string): void {
    run((activeEditor) => activeEditor.makeLink(toAbsoluteUrl(url.trim()), { target: '_blank', rel: 'noopener' }));
  }

  function insertInlineImage(source: string, contentId: string): void {
    run((activeEditor) => activeEditor.insertImage(source, { 'data-content-id': contentId, style: 'max-width:100%' }));
  }

  /** 切换发件账户时只替换签名，用户写的内容与引用保持不动 */
  function replaceSignature(signatureHtml: string): void {
    const activeEditor = editor;
    if (!activeEditor) {
      return;
    }
    const root = activeEditor.getRoot();
    const quote = root.querySelector(QUOTE_SELECTOR);
    const currentSignature = [...root.querySelectorAll(SIGNATURE_SELECTOR)].find((element) => !quote?.contains(element));
    activeEditor.modifyDocument(() => {
      if (!signatureHtml.trim()) {
        currentSignature?.remove();
        return;
      }
      const signature = currentSignature ?? document.createElement('div');
      signature.className = SIGNATURE_SELECTOR.slice(1);
      signature.replaceChildren(sanitizeToFragment(signatureHtml));
      if (!currentSignature) {
        root.insertBefore(signature, quote);
      }
    });
  }

  return {
    format: readonly(format),
    mount,
    destroy,
    readHtml: () => editor?.getHTML() ?? '',
    getRoot: () => editor?.getRoot() ?? null,
    focus: () => editor?.focus(),
    notifyChanged: () => editor?.fireEvent('input'),
    toggleBold: () => run((activeEditor) => (format.isBold ? activeEditor.removeBold() : activeEditor.bold())),
    toggleItalic: () => run((activeEditor) => (format.isItalic ? activeEditor.removeItalic() : activeEditor.italic())),
    toggleUnderline: () => run((activeEditor) => (format.isUnderlined ? activeEditor.removeUnderline() : activeEditor.underline())),
    toggleStrikethrough: () => run((activeEditor) => (format.isStruck ? activeEditor.removeStrikethrough() : activeEditor.strikethrough())),
    toggleQuote: () => run((activeEditor) => (format.isQuoted ? activeEditor.decreaseQuoteLevel() : activeEditor.increaseQuoteLevel())),
    toggleList,
    setAlignment: (alignment: TextAlignment) => run((activeEditor) => activeEditor.setTextAlignment(alignment)),
    setFontSize: (size: string | null) => run((activeEditor) => activeEditor.setFontSize(size)),
    setTextColor: (color: string | null) => run((activeEditor) => activeEditor.setTextColor(color)),
    clearFormatting: () => run((activeEditor) => activeEditor.removeAllFormatting()),
    insertLink,
    removeLink: () => run((activeEditor) => activeEditor.removeLink()),
    insertInlineImage,
    replaceSignature,
  };
}

export type RichTextController = ReturnType<typeof useRichText>;
