import type { DraftAttachmentDto } from '@volant/shared/contracts';
import { getDraftAttachmentUrl } from '../api/draft-api.ts';

const DATA_IMAGE = /^data:(image\/[\w.+-]+);base64,(.*)$/s;
const LOCAL_ATTACHMENT = /\/api\/messages\/\d+\/attachments\/\d+\/content/;

type UploadInlineImage = (file: File) => Promise<DraftAttachmentDto | null>;

function decodeDataImage(source: string): File | null {
  const [, contentType, encodedContent] = DATA_IMAGE.exec(source) ?? [];
  if (!contentType || !encodedContent) {
    return null;
  }
  const bytes = Uint8Array.from(atob(encodedContent), (character) => character.charCodeAt(0));
  return new File([bytes], `图片.${contentType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`, { type: contentType });
}

async function readImage(source: string): Promise<File | null> {
  if (source.startsWith('data:')) {
    return decodeDataImage(source);
  }
  const response = await fetch(source);
  const content = await response.blob();
  return response.ok ? new File([content], '图片.png', { type: content.type }) : null;
}

/**
 * 粘贴进来的图片可能是 data: 地址（多数邮箱会拦截）或本机地址（收件人打不开），
 * 统一转成随信寄出的内嵌附件。返回是否有图片被处理。
 */
export async function adoptPastedImages(root: HTMLElement, draftId: string, upload: UploadInlineImage): Promise<boolean> {
  const images = [...root.querySelectorAll<HTMLImageElement>('img:not([data-content-id]):not([data-remote-src])')].filter(
    ({ src }) => DATA_IMAGE.test(src) || LOCAL_ATTACHMENT.test(src),
  );
  for (const image of images) {
    const file = await readImage(image.src).catch(() => null);
    const attachment = file ? await upload(file) : null;
    if (attachment) {
      image.dataset.contentId = attachment.contentId;
      image.src = getDraftAttachmentUrl(draftId, attachment.id);
    } else {
      image.remove();
    }
  }
  return images.length > 0;
}
