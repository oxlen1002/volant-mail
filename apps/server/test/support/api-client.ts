import { setTimeout as delay } from 'node:timers/promises';
import type { MailSandbox } from '@volant/mail-sandbox';
import type { ApiResponse, CreateAccountBody, MessagePageDto, MessageSummaryDto } from '@volant/shared/contracts';

const POLL_INTERVAL_MS = 50;

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** 以真实用户的方式使用应用：经 /launch 取得会话，再通过 HTTP 接口操作 */
export class ApiClient {
  sessionCookie = '';
  baseUrl = '';

  async signIn(launchUrl: string): Promise<void> {
    this.baseUrl = new URL(launchUrl).origin;
    const response = await fetch(launchUrl, { redirect: 'manual' });
    this.sessionCookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
  }

  fetchRaw(url: string, { method = 'GET', body, headers = {} }: RequestOptions = {}): Promise<Response> {
    const isForm = body instanceof FormData;
    return fetch(`${this.baseUrl}${url}`, {
      method,
      headers: {
        Cookie: this.sessionCookie,
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
    });
  }

  /** 返回统一响应外壳，由测试自行断言错误码 */
  async call<TData>(url: string, options: RequestOptions = {}): Promise<ApiResponse<TData>> {
    return (await (await this.fetchRaw(url, options)).json()) as ApiResponse<TData>;
  }

  /** 期望成功的调用；失败时把错误码与详情一并抛出，便于定位 */
  async request<TData>(url: string, options: RequestOptions = {}): Promise<TData> {
    const response = await this.call<TData>(url, options);
    if (response.code !== 'OK') {
      throw new Error(`${options.method ?? 'GET'} ${url} → ${response.code} ${response.message} ${response.detail ?? ''}`);
    }
    return response.data;
  }

  /** query 形如 `scope=inbox&filter=unread` */
  async listMessages(query: string): Promise<MessageSummaryDto[]> {
    return (await this.request<MessagePageDto>(`/api/messages?limit=100&${query}`)).items;
  }

  async listSubjects(query: string): Promise<string[]> {
    return (await this.listMessages(query)).map((message) => message.subject);
  }

  async findMessage(subject: string, query = 'scope=all-mail'): Promise<MessageSummaryDto> {
    const message = (await this.listMessages(query)).find((candidate) => candidate.subject === subject);
    if (!message) {
      throw new Error(`列表里没有“${subject}”（${query}）`);
    }
    return message;
  }

  /** 反复读取，直到得到结果 */
  async waitFor<TValue>(
    read: () => TValue | undefined | null | false | Promise<TValue | undefined | null | false>,
    description: string,
    timeoutMs = 15_000,
  ): Promise<TValue> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = await read();
      if (value) {
        return value;
      }
      if (Date.now() > deadline) {
        throw new Error(`等待超时：${description}${this.describeRecentActivity()}`);
      }
      await this.waitForActivity(POLL_INTERVAL_MS);
    }
  }

  /** 下一次读取之前的等待；能得知变化的子类可以提前结束 */
  protected waitForActivity(maxWaitMs: number): Promise<void> {
    return delay(maxWaitMs);
  }

  protected describeRecentActivity(): string {
    return '';
  }
}

export function buildAccountRequest(
  sandbox: MailSandbox,
  user: { email: string; password: string; displayName: string },
  overrides: Partial<CreateAccountBody> = {},
): CreateAccountBody {
  return {
    setupId: 'setup',
    email: user.email,
    displayName: user.displayName,
    providerId: 'custom',
    serverProfileId: null,
    servers: {
      imap: { host: '127.0.0.1', port: sandbox.imapPort, security: 'none' },
      smtp: { host: '127.0.0.1', port: sandbox.smtpPort, security: 'none' },
    },
    loginName: null,
    credential: { kind: 'password', password: user.password },
    useProxy: false,
    allowReceiveOnly: false,
    ...overrides,
  };
}
