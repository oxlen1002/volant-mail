import { statSync } from 'node:fs';
import type { SystemInfoDto } from '@volant/shared/contracts';
import { APP_VERSION, type KeyStorage } from '../config/app-config.ts';
import type { AiResultRepository } from '../database/repositories/ai-result-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import { openInSystemBrowser } from '../desktop/external-opener.ts';

interface SystemServiceDependencies {
  messages: MessageRepository;
  aiResults: AiResultRepository;
  dataDir: string;
  databasePath: string;
  keyStorage: KeyStorage;
  getOAuthRedirectUri: () => string;
}

function measureFile(filePath: string): number {
  return statSync(filePath, { throwIfNoEntry: false })?.size ?? 0;
}

export class SystemService {
  readonly #dependencies: SystemServiceDependencies;

  constructor(dependencies: SystemServiceDependencies) {
    this.#dependencies = dependencies;
  }

  describe(): SystemInfoDto {
    const { messages, dataDir, databasePath, keyStorage, getOAuthRedirectUri } = this.#dependencies;
    const cached = messages.countCached();
    return {
      version: APP_VERSION,
      dataDir,
      databaseBytes: measureFile(databasePath) + measureFile(`${databasePath}-wal`),
      cachedMessageCount: cached.messages,
      cachedBodyCount: cached.bodies,
      keyStorage,
      oauthRedirectUri: getOAuthRedirectUri(),
    };
  }

  openExternal(url: string): Promise<void> {
    return openInSystemBrowser(url);
  }

  /** 清除正文以及由正文生成的总结与译文，邮件列表与账户不受影响；再次打开时会重新下载 */
  clearBodyCache(): void {
    this.#dependencies.messages.clearBodies();
    this.#dependencies.aiResults.clear();
  }
}
