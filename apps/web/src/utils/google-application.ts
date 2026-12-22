import type { GoogleApplication } from '@volant/shared/contracts';
import { GOOGLE_CLIENT_ID_PATTERN } from '@volant/shared/providers';

interface ClientFileSection {
  client_id?: unknown;
  client_secret?: unknown;
}

/** 从 Google Cloud 下载的客户端文件：桌面应用在 installed 下，网页应用在 web 下 */
interface ClientFile {
  installed?: ClientFileSection;
  web?: ClientFileSection;
}

export type ClientFileResult = { application: GoogleApplication } | { problem: string };

const GMAIL_API_PAGE_URL = 'https://console.cloud.google.com/apis/library/gmail.googleapis.com';
const UNREADABLE_FILE = { problem: '这不是从 Google Cloud 下载的客户端文件，请重新选择' };

export function isGoogleClientId(text: string): boolean {
  return GOOGLE_CLIENT_ID_PATTERN.test(text);
}

function parseJson(content: string): ClientFile | null {
  try {
    return JSON.parse(content) as ClientFile | null;
  } catch {
    return null;
  }
}

export function parseGoogleClientFile(content: string): ClientFileResult {
  const file = parseJson(content);
  if (file?.web) {
    return { problem: '这是“网页应用”的客户端，请重新创建一个，应用类型选“桌面应用（Desktop app）”' };
  }
  const clientId = file?.installed?.client_id;
  const clientSecret = file?.installed?.client_secret;
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string' || !isGoogleClientId(clientId) || !clientSecret) {
    return UNREADABLE_FILE;
  }
  return { application: { clientId, clientSecret } };
}

/** 客户端 ID 以项目编号开头，据此直接打开用户刚才创建的那个项目 */
export function getGmailApiPageUrl(clientId: string): string {
  const url = new URL(GMAIL_API_PAGE_URL);
  if (isGoogleClientId(clientId)) {
    url.searchParams.set('project', /^\d+/.exec(clientId)?.[0] ?? '');
  }
  return url.toString();
}
