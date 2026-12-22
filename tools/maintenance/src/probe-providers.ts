import { parseArgs } from 'node:util';
import { PROVIDER_CATALOG, type ProviderDefinition, type ServerEndpoint } from '@volant/shared/providers';
import { probeEndpoint, type MailProtocol, type ProbeOptions, type ProbeResult } from './endpoint-probe.ts';

/**
 * 对目录里的每个收发信服务器做一次真实连接，核对主机、端口与证书是否仍然有效。
 * 用法：npm run probe:providers -- [服务商编号…] [--proxy=socks5://127.0.0.1:1080] [--timeout=8000]
 */
const MAX_CONCURRENT_PROBES = 12;
const DEFAULT_TIMEOUT_MS = '8000';

interface ProbeTarget {
  provider: ProviderDefinition;
  profileId: string;
  protocol: MailProtocol;
  endpoint: ServerEndpoint;
}
interface CompletedProbe extends ProbeTarget {
  result: ProbeResult;
}

function listTargets(providers: readonly ProviderDefinition[]): ProbeTarget[] {
  return providers.flatMap((provider) =>
    provider.serverProfiles.flatMap(({ id: profileId, imap, smtp }): ProbeTarget[] => [
      { provider, profileId, protocol: 'IMAP', endpoint: imap },
      ...smtp.map((endpoint): ProbeTarget => ({ provider, profileId, protocol: 'SMTP', endpoint })),
    ]),
  );
}

async function probeAll(targets: readonly ProbeTarget[], options: ProbeOptions): Promise<CompletedProbe[]> {
  const completedProbes: CompletedProbe[] = [];
  const pendingTargets = targets.entries();
  // 多个工作者共用同一个迭代器，天然限制了同时进行的数量
  const work = async (): Promise<void> => {
    for (const [index, target] of pendingTargets) {
      completedProbes[index] = { ...target, result: await probeEndpoint(target.protocol, target.endpoint, options) };
    }
  };
  await Promise.all(Array.from({ length: MAX_CONCURRENT_PROBES }, work));
  return completedProbes;
}

function printProvider(provider: ProviderDefinition, probes: readonly CompletedProbe[]): void {
  console.log(`\n${provider.name}（${provider.id}）`);
  for (const { protocol, endpoint, result } of probes) {
    const address = `${endpoint.host}:${endpoint.port}`.padEnd(34);
    const security = endpoint.security.toUpperCase().padEnd(8);
    console.log(`  ${result.isReachable ? '✔' : '✘'} ${protocol} ${address} ${security} ${String(result.elapsedMs).padStart(5)} ms  ${result.detail}`);
  }
}

/** 收信必须连通；发信只要有一个候选端口可用即可 */
function isProfileUsable(probes: readonly CompletedProbe[]): boolean {
  const isReachable = (protocol: MailProtocol): boolean => probes.some((probe) => probe.protocol === protocol && probe.result.isReachable);
  return isReachable('IMAP') && isReachable('SMTP');
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { proxy: { type: 'string' }, timeout: { type: 'string', default: DEFAULT_TIMEOUT_MS } },
});
const providers = PROVIDER_CATALOG.filter(
  ({ id, serverProfiles }) => serverProfiles.length > 0 && (positionals.length === 0 || positionals.includes(id)),
);
if (providers.length === 0) {
  console.error(`没有这个服务商，可选：${PROVIDER_CATALOG.map(({ id }) => id).join('、')}`);
  process.exit(2);
}

const targets = listTargets(providers);
console.log(`正在检查 ${providers.length} 家服务商的 ${targets.length} 个服务器地址，不会登录任何账户…`);
const probes = await probeAll(targets, { proxyUrl: values.proxy ?? null, timeoutMs: Number(values.timeout) });

const unusableProfiles: string[] = [];
for (const provider of providers) {
  const providerProbes = probes.filter((probe) => probe.provider === provider);
  printProvider(provider, providerProbes);
  for (const { id: profileId } of provider.serverProfiles) {
    if (!isProfileUsable(providerProbes.filter((probe) => probe.profileId === profileId))) {
      unusableProfiles.push(`${provider.name} ${profileId}`);
    }
  }
}
console.log(unusableProfiles.length === 0 ? '\n全部线路可用。' : `\n以下线路不可用，可能是服务商调整，也可能是当前网络封禁了端口：${unusableProfiles.join('、')}`);
process.exitCode = unusableProfiles.length === 0 ? 0 : 1;
