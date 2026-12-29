import { EvmRequestAccountUtils } from '@background/evm/requests/evm-request-account.utils';
import { initEvmRequestHandler } from '@background/evm/requests/init';
import { syncSharedDialogWindow } from '@background/multichain/dialog-coordinator';
import { removeWindow } from '@background/multichain/dialog-lifecycle';
import { PendingRequestAdmission } from '@background/multichain/pending-request-admission';
import { PendingRequestLifecycle } from '@background/multichain/pending-request-lifecycle';
import { PendingRequestStorageUtils } from '@background/multichain/pending-request-storage.utils';
import {
  getPendingRequestLocator,
  getPendingRequestSource,
  hasPendingRequestDocumentIdentity,
  isPendingRequestSourceMatch,
} from '@background/multichain/pending-request.interface';
import { DocumentResponseUtils } from '@background/multichain/document-response.utils';
import {
  EvmDappInfo,
  EvmRequest,
  KeychainEvmRequestWrapper,
  ProviderRpcErrorList,
} from '@interfaces/evm-provider.interface';
import {
  PendingApprovalStage,
  PendingApprovalState,
  PendingRequestLocator,
  PendingRequestSource,
} from '@interfaces/pending-request.interface';
import { EvmAccount } from '@popup/evm/interfaces/wallet.interface';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import { BackgroundCommand } from '@reference-data/background-message-key.enum';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { LocalStorageKeyEnum } from '@reference-data/local-storage-key.enum';
import { VaultKey } from '@reference-data/vault-message-key.enum';
import { getHostnameFromMessageSender } from 'src/utils/browser-origin.utils';
import { CommunicationUtils } from 'src/utils/communication.utils';
import LocalStorageUtils from 'src/utils/localStorage.utils';
import Logger from 'src/utils/logger.utils';
import { RequestPayloadUtils } from 'src/utils/request-payload.utils';
import { ImageUrlUtils } from 'src/utils/image-url.utils';
import VaultUtils from 'src/utils/vault.utils';

if (!process.env.IS_FIREFOX) {
  //@ts-ignore
  global.window = { crypto };
}

let evmRequestHandlerMutationQueue: Promise<void> = Promise.resolve();

export type EvmRequestData = PendingApprovalState & {
  tab?: number;
  request?: EvmRequest;
  request_id?: number;
  dappInfo?: EvmDappInfo;
  arrivalOrder?: number;
  dialogCommand?: DialogCommand;
  dialogData?: Record<string, unknown>;
  byteSize?: number;
};

export type EvmRequestLocator = PendingRequestLocator;

export class EvmRequestHandler {
  requestsData: EvmRequestData[];
  accounts: EvmAccount[];
  windowId: number | undefined;
  constructor() {
    this.requestsData = [];
    this.accounts = [];
    this.windowId = undefined;
  }

  async initFromLocalStorage(
    requestsData: EvmRequestData[],
    // accounts: EvmAccount[],
    windowId?: number,
  ) {
    this.requestsData = requestsData;
    // this.accounts = accounts;
    this.windowId = windowId;
  }

  closeWindow() {
    if (this.windowId) {
      removeWindow(this.windowId);
      this.windowId = undefined;
    }
  }

  async reset(resetWinId: boolean) {
    if (resetWinId) {
      await EvmRequestHandler.removeFromLocalStorage();
    } else {
      this.accounts = [];

      await EvmRequestHandler.withPersistedRequestsData(this, () => []);
    }
  }

  setWindowId(windowId?: number) {
    this.windowId = windowId;
  }

  setKeys(key: string, publicKey: string) {}

  async sendRequest(
    sender: chrome.runtime.MessageSender,
    msg: KeychainEvmRequestWrapper,
  ) {
    await PendingRequestLifecycle.ready();
    const source = getPendingRequestSource(
      sender,
      msg.documentIdentity,
      msg.lifecycleId,
    );
    if (!source) {
      return;
    }
    const canonicalOrigin = source.origin;
    const canonicalDomain = getHostnameFromMessageSender(sender) ?? '';
    const canonicalDappInfo: EvmDappInfo = {
      ...msg.dappInfo,
      origin: canonicalOrigin,
      domain: canonicalDomain,
      protocol: new URL(canonicalOrigin).protocol,
      logo:
        ImageUrlUtils.getSafeImageUrlForOrigin(
          msg.dappInfo.logo,
          canonicalOrigin,
        ) ?? '',
      requestSource: source,
    };
    const payloadSize = RequestPayloadUtils.getRequestPayloadSize(
      {
        ...msg,
        lifecycleId: undefined,
        dappInfo: {
          ...canonicalDappInfo,
          requestSource: { ...source, lifecycleId: undefined },
        },
      },
      RequestPayloadUtils.getMaxRequestBytes('evm', msg.request.method),
    );

    if (!payloadSize.isValid) {
      await this.sendAdmissionError(
        source,
        msg.request.request_id,
        ProviderRpcErrorList.requestLimitExceeded,
      );
      return;
    }

    if (
      EvmRequestAccountUtils.requiresAccountAuthorization(msg.request) &&
      !(await EvmRequestAccountUtils.isRequestedAccountAuthorizedForOrigin(
        msg.request,
        canonicalOrigin,
      ))
    ) {
      await this.sendAdmissionError(
        source,
        msg.request.request_id,
        ProviderRpcErrorList.unauthorized,
      );
      return;
    }

    let admissionResult;
    try {
      const registered = await PendingRequestLifecycle.resumeForAdmission(source);
      admissionResult = await PendingRequestAdmission.admit(
        {
          chain: 'evm',
          requestId: msg.request_id,
          method: msg.request.method,
          source,
          byteSize: payloadSize.byteSize,
        },
        async (arrivalOrder) => {
          await EvmRequestHandler.withPersistedRequestsData(
            this,
            (requestsData) => [
              ...requestsData,
              {
                tab: source.tab,
                request: msg.request,
                request_id: msg.request_id,
                dappInfo: canonicalDappInfo,
                approvalSessionId: PendingRequestLifecycle.getApprovalSessionId(),
                arrivalOrder,
                byteSize: payloadSize.byteSize ?? undefined,
              },
            ],
          );
        },
        () => registered && PendingRequestLifecycle.isCurrent(source),
      );
    } catch (error) {
      Logger.warn(
        `Unable to persist EVM request for ${source.origin} (${msg.request.method}, ${payloadSize.byteSize} bytes)`,
      );
      await this.sendAdmissionError(
        source,
        msg.request.request_id,
        ProviderRpcErrorList.requestLimitExceeded,
      );
      return;
    }

    if (!admissionResult.accepted) {
      await this.sendAdmissionError(
        source,
        msg.request.request_id,
        admissionResult.reason === 'request_pending'
          ? ProviderRpcErrorList.requestAlreadyPending
          : admissionResult.reason === 'request_cancelled'
            ? ProviderRpcErrorList.disconnected
            : ProviderRpcErrorList.requestLimitExceeded,
      );
      return;
    }

    if (!PendingRequestLifecycle.isCurrent(source)) return;
    await initEvmRequestHandler(
      msg.request,
      source.tab,
      canonicalDappInfo,
      this,
    );
  }

  private async sendAdmissionError(
    source: PendingRequestSource,
    requestId: number,
    error: { code: number; message: string },
  ) {
    await DocumentResponseUtils.send(
      source,
      {
        command: BackgroundCommand.SEND_EVM_ERROR,
        value: { requestId, error },
      },
    );
  }

  getRequestData(requestId: number) {
    return this.requestsData.find(
      (request) => request.request_id === requestId,
    );
  }

  getRequestDataByLocator(locator: EvmRequestLocator) {
    return this.requestsData.find((requestData) =>
      EvmRequestHandler.isRequestLocatorMatch(requestData, locator),
    );
  }

  getRequestLocator(requestData: EvmRequestData): EvmRequestLocator | null {
    if (
      requestData.request_id === undefined ||
      requestData.tab === undefined ||
      !requestData.dappInfo?.origin
    ) {
      return null;
    }

    return requestData.dappInfo.requestSource
      ? getPendingRequestLocator(
          requestData.request_id,
          requestData.dappInfo.requestSource,
        )
      : {
          requestId: requestData.request_id,
          tab: requestData.tab,
          frameId: 0,
          origin: requestData.dappInfo.origin,
        };
  }

  getRequest(requestId: number) {
    const requestData = this.getRequestData(requestId);
    return requestData?.request;
  }

  async setRequest(requestId: number, request: EvmRequest) {
    await EvmRequestHandler.withPersistedRequestsData(this, (requestsData) =>
      requestsData.map((requestData) =>
        requestData.request_id === requestId
          ? { ...requestData, request }
          : requestData,
      ),
    );
  }

  async setRequestDialog(
    requestId: number,
    tab: number,
    dialogCommand?: DialogCommand,
    dialogData?: Record<string, unknown>,
  ) {
    await EvmRequestHandler.withPersistedRequestsData(this, (requestsData) =>
      requestsData.map((requestData) =>
        requestData.request_id === requestId && requestData.tab === tab
          ? { ...requestData, dialogCommand, dialogData }
          : requestData,
      ),
    );
  }

  async setRequestDialogByLocator(
    locator: EvmRequestLocator,
    dialogCommand?: DialogCommand,
    dialogData?: Record<string, unknown>,
  ) {
    await EvmRequestHandler.withPersistedRequestsData(this, (requestsData) =>
      requestsData.map((requestData) =>
        EvmRequestHandler.isRequestLocatorMatch(requestData, locator)
          ? { ...requestData, dialogCommand, dialogData }
          : requestData,
      ),
    );
  }

  async removeRequestById(
    requestId: number,
    tab: number,
    shouldSyncDialog = true,
  ) {
    await this.removeRequests(
      (requestData) =>
        requestData.request_id === requestId && requestData.tab === tab,
    );
    if (shouldSyncDialog) {
      await syncSharedDialogWindow();
    }
  }

  async removeRequestByLocator(
    locator: EvmRequestLocator,
    shouldSyncDialog = true,
  ) {
    const removedCount = await this.removeRequests((requestData) =>
      EvmRequestHandler.isRequestLocatorMatch(requestData, locator),
    );
    if (shouldSyncDialog) {
      await syncSharedDialogWindow();
    }
    return removedCount;
  }

  async cancelApproval(locator: EvmRequestLocator, shouldSyncDialog = true) {
    const removed = await this.removeRequests(
      (request) =>
        EvmRequestHandler.isRequestLocatorMatch(request, locator) &&
        request.approvalStage !== 'executing' &&
        request.approvalStage !== 'applying',
    );
    if (removed && shouldSyncDialog) await syncSharedDialogWindow();
    return removed;
  }

  async removePendingAccountRequestsForOrigin(
    origin: string,
  ): Promise<EvmRequestData[]> {
    const removedRequests: EvmRequestData[] = [];

    await this.removeRequests((requestData) => {
      const shouldRemove =
        requestData.dappInfo?.origin === origin &&
        !!requestData.request &&
        EvmRequestAccountUtils.requiresAccountAuthorization(
          requestData.request,
        );
      if (shouldRemove) {
        removedRequests.push(requestData);
      }
      return shouldRemove;
    });

    return removedRequests;
  }

  static async removeStoredRequests(
    matches: (request: EvmRequestData) => boolean,
  ) {
    return EvmRequestHandler.enqueueStorageMutation(async () => {
      const params = await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
      );
      const removed: EvmRequestData[] = [];
      const storedRequests =
        PendingRequestStorageUtils.getStoredRequestEntries<EvmRequestData>(
          params,
        ) ?? [];
      const requestsData = storedRequests.filter((request) => {
        if (!matches(request)) return true;
        removed.push(request);
        return false;
      });
      if (removed.length) {
        await LocalStorageUtils.saveValueInLocalStorage(
          LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
          { ...params, requestsData },
        );
      }
      return removed;
    });
  }

  static async getStoredRequests(): Promise<EvmRequestData[]> {
    const params = await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
    );
    return (
      PendingRequestStorageUtils.getStoredRequestEntries<EvmRequestData>(params) ??
      []
    );
  }

  static async removeApplyingDialogApproval(
    locator?: EvmRequestLocator,
  ): Promise<EvmRequestData | undefined> {
    if (!locator?.lifecycleId || locator.frameId === undefined) return;
    const [removed] = await EvmRequestHandler.removeStoredRequests(
      (request) =>
        request.approvalStage === 'applying' &&
        EvmRequestHandler.isRequestLocatorMatch(request, locator),
    );
    return removed;
  }

  async transitionApproval(
    locator: EvmRequestLocator,
    from: PendingApprovalStage | undefined,
    to: PendingApprovalStage | undefined,
  ): Promise<boolean> {
    let transitioned = false;
    await EvmRequestHandler.withPersistedRequestsData(this, (requests) =>
      requests.map((request) => {
        if (
          !EvmRequestHandler.isRequestLocatorMatch(request, locator) ||
          request.approvalStage !== from ||
          !PendingRequestLifecycle.isCurrent(request.dappInfo?.requestSource)
        ) {
          return request;
        }
        transitioned = true;
        return { ...request, approvalStage: to };
      }),
    );
    return transitioned && PendingRequestLifecycle.isCurrent(
      this.getRequestDataByLocator(locator)?.dappInfo?.requestSource,
    );
  }

  // Local storage methods

  static async getFromLocalStorage() {
    await evmRequestHandlerMutationQueue;
    const windowId = await LocalStorageUtils.getValueFromLocalStorage(
      LocalStorageKeyEnum.DIALOG_WINDOW_ID,
    );
    const requestHandlersParams =
      await LocalStorageUtils.getValueFromLocalStorage(
        LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
      );

    const handler = new EvmRequestHandler();
    handler.windowId = windowId;
    const storedRequests =
      PendingRequestStorageUtils.getStoredRequestEntries<EvmRequestData>(
        requestHandlersParams,
      );
    if (storedRequests) {
      const requestsData = storedRequests.filter(
        (requestData) =>
          hasPendingRequestDocumentIdentity(
            requestData.dappInfo?.requestSource,
          ),
      );
      await handler.initFromLocalStorage(
        requestsData,
        // requestHandlersParams.accounts,
        windowId,
      );
    }
    const mk = await VaultUtils.getValueFromVault(VaultKey.__MK);
    if (mk)
      handler.accounts =
        await EvmWalletUtils.rebuildAccountsFromLocalStorage(mk);
    return handler;
  }

  async saveInLocalStorage() {
    await EvmRequestHandler.withPersistedRequestsData(
      this,
      (persistedRequestsData) => persistedRequestsData,
    );
  }

  static async removeFromLocalStorage() {
    await EvmRequestHandler.enqueueStorageMutation(async () => {
      await LocalStorageUtils.removeFromLocalStorage(
        LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
      );
    });
  }

  private static async withPersistedRequestsData(
    handler: EvmRequestHandler,
    mutate: (
      requestsData: EvmRequestData[],
    ) => EvmRequestData[] | Promise<EvmRequestData[]>,
  ) {
    await EvmRequestHandler.enqueueStorageMutation(async () => {
      const requestHandlersParams =
        await LocalStorageUtils.getValueFromLocalStorage(
          LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
        );
      const requestsData =
        PendingRequestStorageUtils.getStoredRequestEntries<EvmRequestData>(
          requestHandlersParams,
        ) ??
        handler.requestsData.filter(
          (request) => !request.dappInfo?.requestSource?.lifecycleId,
        );
      const nextRequestsData = await mutate(requestsData);

      await LocalStorageUtils.saveValueInLocalStorage(
        LocalStorageKeyEnum.__EVM_REQUEST_HANDLER,
        { requestsData: nextRequestsData },
      );
      handler.requestsData = nextRequestsData;
    });
  }

  private async removeRequests(
    matches: (requestData: EvmRequestData) => boolean,
  ) {
    let removedCount = 0;
    await EvmRequestHandler.withPersistedRequestsData(this, (requestsData) =>
      requestsData.filter((requestData) => {
        if (!matches(requestData)) return true;
        removedCount += 1;
        return false;
      }),
    );
    return removedCount;
  }

  private static enqueueStorageMutation<T>(mutation: () => Promise<T>) {
    const runMutation = evmRequestHandlerMutationQueue.then(mutation, mutation);
    evmRequestHandlerMutationQueue = runMutation.then(
      () => undefined,
      () => undefined,
    );
    return runMutation;
  }

  private static isRequestLocatorMatch(
    requestData: EvmRequestData,
    locator: EvmRequestLocator,
  ) {
    if (
      requestData.request_id === locator.requestId &&
      requestData.tab === locator.tab &&
      requestData.dappInfo?.origin === locator.origin
    ) {
      const source = requestData.dappInfo?.requestSource;
      if (!source) {
        return (
          !locator.lifecycleId &&
          (locator.frameId === undefined || locator.frameId === 0)
        );
      }
      if (
        (source.documentIdentity || locator.documentIdentity) &&
        source.documentIdentity !== locator.documentIdentity
      ) {
        return false;
      }
      if (source.lifecycleId !== locator.lifecycleId) return false;
      if (locator.frameId === undefined) return true;
      return isPendingRequestSourceMatch(source, {
        tab: locator.tab,
        frameId: locator.frameId,
        documentId: locator.documentId,
        documentIdentity: locator.documentIdentity,
        lifecycleId: locator.lifecycleId,
        origin: locator.origin,
      });
    }
    return false;
  }
}
