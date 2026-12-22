import { PROVIDER_CATALOG } from './provider-catalog.ts';
import type { ProviderDefinition, ServerProfile } from './provider-types.ts';

export interface ProviderMatch {
  provider: ProviderDefinition;
  serverProfile: ServerProfile;
}

export function extractDomain(email: string): string {
  const separatorIndex = email.lastIndexOf('@');
  return separatorIndex < 0 ? '' : email.slice(separatorIndex + 1).trim().toLowerCase();
}

/** 后缀匹配必须落在域名边界上，避免 evilzoho.com 命中 zoho.com */
function matchesDomainSuffix(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

/** 取最长的命中后缀：vip.163.com 必须落到 VIP 线路，而不是更短的 163.com */
function findMostSpecificMatch(host: string, selectSuffixes: (profile: ServerProfile) => string[]): ProviderMatch | null {
  let bestMatch: ProviderMatch | null = null;
  let bestSuffixLength = 0;
  for (const provider of PROVIDER_CATALOG) {
    for (const serverProfile of provider.serverProfiles) {
      for (const suffix of selectSuffixes(serverProfile)) {
        if (suffix.length > bestSuffixLength && matchesDomainSuffix(host, suffix)) {
          bestMatch = { provider, serverProfile };
          bestSuffixLength = suffix.length;
        }
      }
    }
  }
  return bestMatch;
}

export function findProviderByDomain(domain: string): ProviderMatch | null {
  return findMostSpecificMatch(domain.trim().toLowerCase(), (profile) => profile.domains);
}

/** 企业自有域名通过 MX 记录识别实际托管的服务商 */
export function findProviderByMxHosts(mxHosts: string[]): ProviderMatch | null {
  for (const mxHost of mxHosts) {
    const match = findMostSpecificMatch(mxHost.trim().toLowerCase().replace(/\.$/, ''), (profile) => profile.mxSuffixes);
    if (match) {
      return match;
    }
  }
  return null;
}
