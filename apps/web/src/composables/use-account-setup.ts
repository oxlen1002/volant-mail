import type {
  AccountDto,
  CreateAccountBody,
  FailureInfo,
  ProviderDiscoveryDto,
  SetupStep,
  SetupStepState,
} from '@volant/shared/contracts';
import { extractDomain, findProviderByDomain, getProvider, type ProviderId, type ServerProfile } from '@volant/shared/providers';
import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import { accountApi } from '../api/account-api.ts';
import { eventStream } from '../api/event-stream.ts';
import { describeFailure, isAbortError, type DisplayFailure } from '../api/http-client.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { isSameAddress, isValidAddress } from '../utils/mail-address.ts';
import { createDebouncer } from '../utils/schedule.ts';
import { createEmptyServerFields, profileToServerFields, toServerFields, toServerPair, type ServerFields } from '../utils/server-endpoint.ts';
import { joinWithSpacing } from '../utils/text-spacing.ts';
import { useMicrosoftOAuth, type MicrosoftGrant } from './use-microsoft-oauth.ts';

const DISCOVERY_DELAY_MS = 450;

export type SetupPhase = 'editing' | 'verifying' | 'completed';
export type SetupStepStatus = SetupStepState | 'waiting';
type SetupField = 'email' | 'password' | 'servers';

const createWaitingSteps = (): Record<SetupStep, SetupStepStatus> => ({ imap: 'waiting', folders: 'waiting', smtp: 'waiting' });

/**
 * 接入一个邮箱的完整流程：选择或识别服务商 → 填写凭据 → 真实登录验证 → 完成。
 * 界面组件只负责展示，所有规则集中在这里。
 */
export function useAccountSetup() {
  const accounts = useAccountStore();
  const folders = useFolderStore();
  const preferences = usePreferenceStore();
  const oauth = useMicrosoftOAuth();

  const providerId = ref<ProviderId | null>(null);
  const serverProfileId = ref<string | null>(null);
  const form = reactive({ email: '', password: '', displayName: '', loginName: '', useProxy: false });
  const servers = ref(createEmptyServerFields());
  /** 用户改动过服务器地址后，不再使用目录里的预设 */
  const isServerEdited = ref(false);
  const isServerPanelOpen = ref(false);

  const isDiscovering = ref(false);
  const discovery = shallowRef<ProviderDiscoveryDto | null>(null);
  let isProviderPinned = false;
  let discoveryController: AbortController | null = null;

  const phase = ref<SetupPhase>('editing');
  const steps = ref(createWaitingSteps());
  const failure = shallowRef<DisplayFailure | null>(null);
  const fieldErrors = ref<Partial<Record<SetupField, string>>>({});
  const createdAccount = shallowRef<AccountDto | null>(null);
  /** 接入成功的时刻，盖在信封的邮戳上 */
  const completedAt = ref(0);
  /** 收信已接入，但发信没有验证通过的原因 */
  const outgoingFailure = shallowRef<FailureInfo | null>(null);
  let setupId = '';
  let grant: MicrosoftGrant | null = null;

  const provider = computed(() => (providerId.value ? getProvider(providerId.value) : null));
  const serverProfile = computed(() => provider.value?.serverProfiles.find(({ id }) => id === serverProfileId.value) ?? null);
  const isOAuth = computed(() => provider.value?.authMethod === 'oauth2');
  const isMicrosoftConfigured = computed(() => preferences.preferences.microsoftClientId !== '');
  const isProxyConfigured = computed(() => preferences.preferences.proxyUrl !== '');
  const consoleUrl = computed(() => serverProfile.value?.consoleUrl ?? provider.value?.consoleUrl ?? null);
  /** 地址属于另一家服务商时提醒，但不擅自更改用户的选择 */
  const suggestedProvider = computed(() => {
    const isConfident = discovery.value?.source === 'domain' || discovery.value?.source === 'mx-record';
    return isConfident && discovery.value && discovery.value.providerId !== providerId.value ? getProvider(discovery.value.providerId) : null;
  });
  const canReceiveOnly = computed(() => failure.value !== null && steps.value.smtp === 'failed');

  // ---------- 服务商与线路 ----------

  function findProfileForEmail(profiles: readonly ServerProfile[]): ServerProfile | null {
    const domain = extractDomain(form.email);
    return profiles.find(({ domains }) => domains.includes(domain)) ?? profiles[0] ?? null;
  }

  function resetOutcome(): void {
    phase.value = 'editing';
    steps.value = createWaitingSteps();
    failure.value = null;
    outgoingFailure.value = null;
    fieldErrors.value = {};
  }

  function applyProvider(nextProviderId: ProviderId, preferredProfileId: string | null): void {
    const { serverProfiles } = getProvider(nextProviderId);
    if (providerId.value !== nextProviderId) {
      form.password = '';
      grant = null;
      resetOutcome();
    }
    providerId.value = nextProviderId;
    isServerEdited.value = false;
    const nextProfile = serverProfiles.find(({ id }) => id === preferredProfileId) ?? findProfileForEmail(serverProfiles);
    serverProfileId.value = nextProfile?.id ?? null;
    servers.value = nextProfile ? profileToServerFields(nextProfile) : createEmptyServerFields();
  }

  function applyDiscovery(result: ProviderDiscoveryDto): void {
    discovery.value = result;
    if (isProviderPinned && result.providerId !== providerId.value) {
      return;
    }
    applyProvider(result.providerId, result.serverProfileId);
    if (result.servers) {
      servers.value = toServerFields(result.servers);
    }
    isServerPanelOpen.value = result.providerId === 'custom' && !result.servers;
  }

  /** 用户亲手挑选的服务商不会被自动识别覆盖 */
  function selectProvider(nextProviderId: ProviderId): void {
    isProviderPinned = true;
    const isMatchingDiscovery = discovery.value?.providerId === nextProviderId;
    applyProvider(nextProviderId, isMatchingDiscovery ? (discovery.value?.serverProfileId ?? null) : null);
    isServerPanelOpen.value = false;
    if (nextProviderId === 'custom' && isValidAddress(form.email)) {
      void identify();
    }
  }

  function clearProvider(): void {
    isProviderPinned = false;
    providerId.value = null;
    resetOutcome();
  }

  function selectServerProfile(profileId: string): void {
    const profile = provider.value?.serverProfiles.find(({ id }) => id === profileId);
    if (profile) {
      serverProfileId.value = profile.id;
      servers.value = profileToServerFields(profile);
      isServerEdited.value = false;
    }
  }

  function editServers(nextServers: ServerFields): void {
    servers.value = nextServers;
    isServerEdited.value = true;
    delete fieldErrors.value.servers;
  }

  // ---------- 自动识别 ----------

  async function identify(): Promise<void> {
    discoveryController?.abort();
    isDiscovering.value = false;
    const email = form.email.trim();
    // 域名还没输完时先不查询
    if (!isValidAddress(email) || !extractDomain(email).includes('.')) {
      discovery.value = null;
      return;
    }
    const knownMatch = findProviderByDomain(extractDomain(email));
    if (knownMatch) {
      applyDiscovery({ providerId: knownMatch.provider.id, serverProfileId: knownMatch.serverProfile.id, servers: null, source: 'domain' });
      return;
    }
    const controller = new AbortController();
    discoveryController = controller;
    isDiscovering.value = true;
    try {
      applyDiscovery(await accountApi.discover(email, controller.signal));
    } catch (error) {
      // 识别只是便利功能，失败时用户仍可以自己选择服务商
      if (!isAbortError(error)) {
        discovery.value = null;
      }
    } finally {
      if (discoveryController === controller) {
        isDiscovering.value = false;
      }
    }
  }

  const discoveryDebouncer = createDebouncer(DISCOVERY_DELAY_MS, () => {
    if (phase.value === 'editing') {
      void identify();
    }
  });
  watch(
    () => form.email,
    (email) => {
      delete fieldErrors.value.email;
      // 授权只对登录时的那个地址有效
      if (!isSameAddress(email, grant?.email ?? '')) {
        grant = null;
      }
      discoveryDebouncer.trigger();
    },
  );
  watch(
    () => form.password,
    () => delete fieldErrors.value.password,
  );

  // ---------- 验证 ----------

  function validate(): boolean {
    const errors: Partial<Record<SetupField, string>> = {};
    if (!isOAuth.value) {
      if (!isValidAddress(form.email.trim())) {
        errors.email = form.email.trim() ? '邮箱地址格式不正确' : '请填写邮箱地址';
      }
      if (!form.password.trim()) {
        errors.password = joinWithSpacing('请填写', provider.value?.credentialLabel ?? '授权码');
      }
    }
    const needsServers = providerId.value === 'custom' || isServerEdited.value;
    if (needsServers && !toServerPair(servers.value)) {
      errors.servers = '请填写完整的 IMAP 与 SMTP 地址和端口';
      isServerPanelOpen.value = true;
    }
    fieldErrors.value = errors;
    return Object.keys(errors).length === 0;
  }

  async function prepareCredential(): Promise<CreateAccountBody['credential'] | null> {
    if (!isOAuth.value) {
      return { kind: 'password', password: form.password };
    }
    // 发信验证失败后重试时，沿用刚才的授权，不必再登录一次
    grant ??= await oauth.authorize({ purpose: 'mail', emailHint: form.email.trim(), accountId: null });
    if (!grant?.grantId) {
      return null;
    }
    form.email = grant.email ?? form.email;
    return { kind: 'oauth2', grantId: grant.grantId };
  }

  async function submit({ allowReceiveOnly = false } = {}): Promise<void> {
    if (!provider.value || phase.value === 'verifying' || !validate()) {
      return;
    }
    discoveryDebouncer.cancel();
    failure.value = null;
    steps.value = createWaitingSteps();
    setupId = crypto.randomUUID();
    phase.value = 'verifying';
    try {
      const credential = await prepareCredential();
      if (!credential) {
        phase.value = 'editing';
        return;
      }
      const account = await accountApi.create({
        setupId,
        email: form.email.trim(),
        displayName: form.displayName.trim(),
        providerId: provider.value.id,
        serverProfileId: serverProfileId.value,
        servers: provider.value.id === 'custom' || isServerEdited.value ? toServerPair(servers.value) : null,
        loginName: form.loginName.trim() || null,
        credential,
        useProxy: form.useProxy,
        allowReceiveOnly,
      });
      accounts.upsert(account);
      createdAccount.value = account;
      completedAt.value = Date.now();
      phase.value = 'completed';
      form.password = '';
      folders.scheduleReload();
    } catch (error) {
      failure.value = describeFailure(error);
      phase.value = 'editing';
      if (failure.value.code === 'OAUTH_GRANT_EXPIRED') {
        grant = null;
      }
    }
  }

  /** 微软停用 SMTP 的账户，追加一次授权后改用 Graph 发信 */
  async function authorizeGraphSending(): Promise<void> {
    if (!createdAccount.value) {
      return;
    }
    failure.value = null;
    try {
      const result = await oauth.authorize({ purpose: 'graph-send', emailHint: createdAccount.value.email, accountId: createdAccount.value.id });
      if (result) {
        outgoingFailure.value = null;
      }
    } catch (error) {
      failure.value = describeFailure(error);
    }
  }

  function startAnother(): void {
    createdAccount.value = null;
    discovery.value = null;
    Object.assign(form, { email: '', password: '', loginName: '', useProxy: false });
    isServerPanelOpen.value = false;
    clearProvider();
  }

  const unsubscribe = eventStream.on('account.setup-progress', (event) => {
    if (event.setupId !== setupId) {
      return;
    }
    steps.value = { ...steps.value, [event.step]: event.state };
    if (event.step === 'smtp' && event.state === 'skipped') {
      outgoingFailure.value = event.failure;
    }
  });
  onScopeDispose(() => {
    unsubscribe();
    discoveryDebouncer.cancel();
    discoveryController?.abort();
  });

  return reactive({
    form,
    providerId,
    provider,
    serverProfileId,
    servers,
    isServerPanelOpen,
    isDiscovering,
    suggestedProvider,
    isOAuth,
    isMicrosoftConfigured,
    isProxyConfigured,
    isWaitingForBrowser: oauth.isWaiting,
    consoleUrl,
    phase,
    steps,
    failure,
    fieldErrors,
    canReceiveOnly,
    outgoingFailure,
    createdAccount,
    completedAt,
    selectProvider,
    clearProvider,
    selectServerProfile,
    editServers,
    submit,
    cancelAuthorization: oauth.cancel,
    authorizeGraphSending,
    startAnother,
  });
}

export type AccountSetup = ReturnType<typeof useAccountSetup>;
