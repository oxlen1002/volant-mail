import type { AccountDto, DraftDto, Preferences, ServerEvent } from '@volant/shared/contracts';
import type { EventBus } from '../events/event-bus.ts';
import type { AccountService } from '../services/account-service.ts';
import type { DesktopRequestService } from '../services/desktop-request-service.ts';
import type { FolderService } from '../services/folder-service.ts';
import type { MessageService } from '../services/message-service.ts';
import type { PreferenceService } from '../services/preference-service.ts';
import { Debouncer } from '../utils/async-control.ts';
import type { DesktopHost, HostReport } from './desktop-host.ts';
import {
  BACKGROUND_NOTICE,
  type DesktopNotice,
  describeExpiredLogin,
  describeFailedDelivery,
  describeFailedSynchronization,
  describeReceivedMails,
  NOTHING_NEW_NOTICE,
} from './desktop-notice.ts';
import { describeTrayStatus } from './tray-status.ts';

/** 同步时文件夹会接连变化，合并成一次刷新 */
const TRAY_REFRESH_DELAY_MS = 300;

export interface DesktopPresenceDependencies {
  host: DesktopHost;
  accountService: AccountService;
  desktopRequests: DesktopRequestService;
  events: EventBus;
  folderService: FolderService;
  messageService: MessageService;
  preferences: PreferenceService;
  showWindow: () => void;
  requestExit: () => void;
}

/** 应用在桌面上的存在：托盘图标的状态、系统通知，以及用户在它们上面的操作。窗口关掉后仍然有效 */
export class DesktopPresence {
  readonly #dependencies: DesktopPresenceDependencies;
  /** 已经提醒过、问题还没有解决的账户与信件，不再重复打扰 */
  readonly #expiredAccountIds = new Set<string>();
  readonly #failedDraftIds = new Set<string>();
  readonly #trayDebouncer = new Debouncer(TRAY_REFRESH_DELAY_MS, () => this.#refreshTray());
  #unsubscribers: Array<() => void> = [];

  constructor(dependencies: DesktopPresenceDependencies) {
    this.#dependencies = dependencies;
  }

  /** 窗口全部关闭后是否留下来继续收信。桌面程序已经不在时没有托盘图标，留下来用户就再也找不到它了 */
  get staysInBackground(): boolean {
    const { host, preferences } = this.#dependencies;
    return host.isConnected && preferences.current.runsInBackground;
  }

  start(): void {
    const { events, host, preferences } = this.#dependencies;
    this.#unsubscribers = [
      host.subscribe((report) => this.#handleReport(report)),
      events.subscribe((event) => this.#handleEvent(event)),
      preferences.subscribe((current) => this.#applyLoginItem(current)),
    ];
    this.#refreshTray();
    // 程序文件可能换过位置，每次启动都重新登记一次
    this.#applyLoginItem(preferences.current);
  }

  stop(): void {
    this.#trayDebouncer.cancel();
    for (const unsubscribe of this.#unsubscribers) {
      unsubscribe();
    }
  }

  /** 第一次转入后台时说明一次，否则用户会以为程序已经退出 */
  explainBackground(): void {
    const { preferences } = this.#dependencies;
    if (!preferences.current.isBackgroundExplained) {
      this.#notify(BACKGROUND_NOTICE);
      preferences.update({ isBackgroundExplained: true });
    }
  }

  #handleReport(report: HostReport): void {
    const { desktopRequests, requestExit, showWindow } = this.#dependencies;
    switch (report.type) {
      case 'open':
        if (report.messageId !== null) {
          desktopRequests.submit({ kind: 'open-message', messageId: report.messageId });
        }
        showWindow();
        break;
      case 'compose':
        desktopRequests.submit({ kind: 'compose' });
        showWindow();
        break;
      case 'synchronize':
        void this.#synchronize();
        break;
      case 'exit':
        requestExit();
        break;
    }
  }

  #handleEvent(event: ServerEvent): void {
    switch (event.type) {
      case 'messages.received':
        if (this.#dependencies.preferences.current.desktopNotifications) {
          this.#notify(describeReceivedMails(event.messages, event.receivedCount));
        }
        break;
      case 'draft.updated':
        this.#remindFailedDelivery(event.draft);
        break;
      case 'account.updated':
        this.#remindExpiredLogin(event.account);
        this.#trayDebouncer.trigger();
        break;
      case 'account.removed':
      case 'folders.changed':
        this.#trayDebouncer.trigger();
        break;
    }
  }

  /** 失败的信在重新寄出之前，每次修改都会再次发布 */
  #remindFailedDelivery(draft: DraftDto): void {
    if (draft.status !== 'failed') {
      this.#failedDraftIds.delete(draft.id);
    } else if (!this.#failedDraftIds.has(draft.id)) {
      this.#failedDraftIds.add(draft.id);
      this.#notify(describeFailedDelivery(draft));
    }
  }

  /** 重连时状态会在“连接中”与“需要登录”之间来回，真正连上之后才算解决 */
  #remindExpiredLogin(account: AccountDto): void {
    if (account.status === 'online') {
      this.#expiredAccountIds.delete(account.id);
    } else if (account.status === 'auth-required' && !this.#expiredAccountIds.has(account.id)) {
      this.#expiredAccountIds.add(account.id);
      this.#notify(describeExpiredLogin(account));
    }
  }

  /** 用户主动要求收信，没有新邮件也要给出回应 */
  async #synchronize(): Promise<void> {
    const { events, messageService } = this.#dependencies;
    let hasReceived = false;
    const unsubscribe = events.subscribe((event) => {
      hasReceived ||= event.type === 'messages.received';
    });
    try {
      await messageService.refresh({ scope: 'inbox' });
      if (!hasReceived) {
        this.#notify(NOTHING_NEW_NOTICE);
      }
    } catch (error) {
      this.#notify(describeFailedSynchronization(error));
    } finally {
      unsubscribe();
    }
  }

  #refreshTray(): void {
    const { accountService, folderService, host } = this.#dependencies;
    host.send({ type: 'update-tray', ...describeTrayStatus(accountService.list(), folderService.list()) });
  }

  #applyLoginItem({ launchesAtLogin }: Preferences): void {
    this.#dependencies.host.send({ type: 'set-login-item', isEnabled: launchesAtLogin });
  }

  #notify(notice: DesktopNotice | null): void {
    if (notice) {
      this.#dependencies.host.send({ type: 'notify', ...notice });
    }
  }
}
