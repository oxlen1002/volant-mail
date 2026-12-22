import { Type, type Static } from 'typebox';

export const OpenExternalBodySchema = Type.Object({
  url: Type.String({ minLength: 1, maxLength: 4096, pattern: '^https?://' }),
});
export type OpenExternalBody = Static<typeof OpenExternalBodySchema>;

export const TrustSenderBodySchema = Type.Object({
  address: Type.String({ minLength: 3, maxLength: 254 }),
});
export type TrustSenderBody = Static<typeof TrustSenderBodySchema>;

export interface SystemInfoDto {
  version: string;
  dataDir: string;
  databaseBytes: number;
  cachedMessageCount: number;
  cachedBodyCount: number;
  keyStorage: 'system-keychain' | 'local-file';
  oauthRedirectUri: string;
}
