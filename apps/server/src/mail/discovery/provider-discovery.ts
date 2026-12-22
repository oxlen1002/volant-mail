import { Resolver } from 'node:dns/promises';
import { connect as connectTcp, type Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';
import type { ProviderDiscoveryDto } from '@volant/shared/contracts';
import {
  extractDomain,
  findProviderByDomain,
  findProviderByMxHosts,
  type ProviderMatch,
  type ServerEndpoint,
} from '@volant/shared/providers';
import { MAIL_POLICY } from '../../config/mail-policy.ts';

type ServerPair = { imap: ServerEndpoint; smtp: ServerEndpoint };

const { dnsTimeoutMs, probeTimeoutMs } = MAIL_POLICY.discovery;

/** 用问候语确认对方真的是邮件服务器：代理软件会让任意域名的端口都显示为可连接 */
const GREETING_PATTERNS = { imap: /^\* (OK|PREAUTH)/, smtp: /^220[ -]/ } as const;

const NOT_FOUND: ProviderDiscoveryDto = {
  providerId: 'custom',
  serverProfileId: null,
  servers: null,
  source: 'none',
};

function readGreeting(endpoint: ServerEndpoint): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket: Socket =
      endpoint.security === 'tls'
        ? connectTls({ host: endpoint.host, port: endpoint.port, servername: endpoint.host })
        : connectTcp({ host: endpoint.host, port: endpoint.port });
    const deadline = setTimeout(() => socket.destroy(new Error('探测超时')), probeTimeoutMs);
    socket.once('data', (data) => {
      resolve(data.toString('latin1'));
      socket.destroy();
    });
    socket.once('error', reject);
    socket.once('close', () => {
      clearTimeout(deadline);
      reject(new Error('连接在返回问候语之前关闭'));
    });
  });
}

async function isMailServer(endpoint: ServerEndpoint, protocol: keyof typeof GREETING_PATTERNS): Promise<boolean> {
  try {
    return GREETING_PATTERNS[protocol].test(await readGreeting(endpoint));
  } catch {
    return false;
  }
}

/** 所有候选同时探测，但按优先级取第一个可用的，避免逐个超时让用户干等 */
async function findFirstReachable(
  candidates: ServerEndpoint[],
  protocol: keyof typeof GREETING_PATTERNS,
): Promise<ServerEndpoint | null> {
  const probes = candidates.map((endpoint) => isMailServer(endpoint, protocol));
  for (const [index, probe] of probes.entries()) {
    if (await probe) {
      return candidates[index] ?? null;
    }
  }
  return null;
}

/**
 * 根据邮箱地址推断服务商与服务器地址。
 * 顺序：已知域名 → MX 记录识别企业托管 → SRV 记录（RFC 6186）→ 常见主机名探测。
 */
export class ProviderDiscovery {
  readonly #resolver = new Resolver({ timeout: dnsTimeoutMs, tries: 1 });

  async discover(email: string): Promise<ProviderDiscoveryDto> {
    const domain = extractDomain(email);
    if (!domain.includes('.')) {
      return NOT_FOUND;
    }
    const domainMatch = findProviderByDomain(domain);
    if (domainMatch) {
      return this.#toDiscovery(domainMatch, 'domain');
    }
    const mxMatch = findProviderByMxHosts(await this.#resolveMxHosts(domain));
    if (mxMatch) {
      return this.#toDiscovery(mxMatch, 'mx-record');
    }
    const declaredServers = await this.#resolveServiceRecords(domain);
    if (declaredServers) {
      return { ...NOT_FOUND, servers: declaredServers, source: 'srv-record' };
    }
    const probedServers = await this.#probeCommonHosts(domain);
    return probedServers ? { ...NOT_FOUND, servers: probedServers, source: 'host-probe' } : NOT_FOUND;
  }

  #toDiscovery({ provider, serverProfile }: ProviderMatch, source: ProviderDiscoveryDto['source']): ProviderDiscoveryDto {
    return { providerId: provider.id, serverProfileId: serverProfile.id, servers: null, source };
  }

  async #resolveMxHosts(domain: string): Promise<string[]> {
    try {
      const records = await this.#resolver.resolveMx(domain);
      return records.sort((left, right) => left.priority - right.priority).map((record) => record.exchange);
    } catch {
      return [];
    }
  }

  async #resolveServiceRecords(domain: string): Promise<ServerPair | null> {
    const resolveService = async (service: string, security: ServerEndpoint['security']): Promise<ServerEndpoint | null> => {
      try {
        const [record] = await this.#resolver.resolveSrv(`${service}._tcp.${domain}`);
        // 目标为空或 “.” 表示域名所有者明确声明不提供该服务
        return record && record.name && record.name !== '.' ? { host: record.name, port: record.port, security } : null;
      } catch {
        return null;
      }
    };
    const [imap, implicitTlsSmtp, submission] = await Promise.all([
      resolveService('_imaps', 'tls'),
      resolveService('_submissions', 'tls'),
      resolveService('_submission', 'starttls'),
    ]);
    const smtp = implicitTlsSmtp ?? submission;
    return imap && smtp ? { imap, smtp } : null;
  }

  async #probeCommonHosts(domain: string): Promise<ServerPair | null> {
    const [imap, smtp] = await Promise.all([
      findFirstReachable(
        [`imap.${domain}`, `mail.${domain}`, domain].map((host) => ({ host, port: 993, security: 'tls' })),
        'imap',
      ),
      findFirstReachable(
        [`smtp.${domain}`, `mail.${domain}`, domain].flatMap((host): ServerEndpoint[] => [
          { host, port: 465, security: 'tls' },
          { host, port: 587, security: 'starttls' },
        ]),
        'smtp',
      ),
    ]);
    return imap && smtp ? { imap, smtp } : null;
  }
}
