import { SVGIcons } from '@common-ui/icons.enum';
import { ModalPresentation } from '@common-ui/modal/modal.component';
import { SVGIcon } from '@common-ui/svg-icon/svg-icon.component';
import SignTransaction, {
  SignFromLedgerRequestMessage,
} from '@dialog/hive/sign-transaction/sign-transaction';
import {
  DialogQueueMessage,
  ErrorMessage,
  EvmRequestMessage,
  FeedbackMessage,
  HiveRequestMessage,
  RequestAddEvmChainMessage,
  ResultMessage,
} from '@dialog/interfaces/messages.interface';
import { DialogError } from '@dialog/multichain/error/error';
import { RequestConfirmation } from '@dialog/multichain/request/request-confirmation/request-confirmation';
import { RequestResponse } from '@dialog/multichain/request/request-response/request-response';
import AddAccountQR, {
  AddAccountQRMessage,
} from '@dialog/pages/add-account-qr/add-account-qr';
import {
  KeylessUsernameComponent,
  KeylessUsernameMessage,
} from '@dialog/pages/keyless-username/keyless-username';
import { DialogCommand } from '@reference-data/dialog-message-key.enum';
import { PendingRequestSource } from '@interfaces/pending-request.interface';
import React, { useEffect, useState } from 'react';

interface Props {
  message:
    | SignFromLedgerRequestMessage
    | KeylessUsernameMessage
    | AddAccountQRMessage
    | HiveRequestMessage
    | EvmRequestMessage
    | RequestAddEvmChainMessage;
  feedBackMessage: FeedbackMessage | null;
  setFeedBackMessage: (feedBackMessage: FeedbackMessage | null) => void;
}

export const DialogConfirmationPage = ({
  message,
  feedBackMessage,
  setFeedBackMessage,
}: Props) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [requestQueue, setRequestQueue] = useState<DialogQueueMessage[]>([]);
  const [hasQueueState, setHasQueueState] = useState(false);

  const isConfirmMessage = (
    currentMessage: Props['message'],
  ): currentMessage is HiveRequestMessage | EvmRequestMessage => {
    return (
      'command' in currentMessage &&
      (currentMessage.command === DialogCommand.SEND_DIALOG_CONFIRM ||
        currentMessage.command === DialogCommand.SEND_DIALOG_CONFIRM_EVM)
    );
  };

  const getMessageKey = (queuedMessage: Props['message'], index: number) => {
    if (!('command' in queuedMessage)) {
      return `ledger-${index}`;
    }

    if (isConfirmMessage(queuedMessage)) {
      const source = getMessageRequestSource(queuedMessage);
      return `${queuedMessage.command}-${queuedMessage.tab}-${source?.frameId ?? 0}-${source?.documentId ?? 'legacy'}-${source?.documentIdentity ?? 'legacy-context'}-${source?.lifecycleId ?? 'legacy-connection'}-${queuedMessage.request.request_id}`;
    }

    return `${queuedMessage.command}-${index}`;
  };

  const getMessageRequestSource = (
    queuedMessage: HiveRequestMessage | EvmRequestMessage,
  ) =>
    queuedMessage.command === DialogCommand.SEND_DIALOG_CONFIRM
      ? queuedMessage.requestSource
      : queuedMessage.dappInfo.requestSource;

  const isSameQueuedRequest = (
    item: DialogQueueMessage,
    requestId: number,
    tab: number,
    source?: PendingRequestSource,
  ) => {
    if (item.request.request_id !== requestId || item.tab !== tab) return false;
    if (!source) return true;
    const itemSource = getMessageRequestSource(item);
    return (
      itemSource?.frameId === source.frameId &&
      itemSource?.documentId === source.documentId &&
      itemSource?.documentIdentity === source.documentIdentity &&
      itemSource?.lifecycleId === source.lifecycleId &&
      itemSource?.origin === source.origin
    );
  };

  const removeRequestFromQueue = (
    requestId: number,
    tab: number,
    source?: PendingRequestSource,
  ) => {
    setHasQueueState(true);
    setRequestQueue((previousQueue) => {
      const removedIndex = previousQueue.findIndex(
        (item) => isSameQueuedRequest(item, requestId, tab, source),
      );

      if (removedIndex === -1) {
        return previousQueue;
      }

      const nextQueue = previousQueue.filter(
        (item) => !isSameQueuedRequest(item, requestId, tab, source),
      );

      setSelectedIndex((currentIndex) => {
        if (!nextQueue.length) return 0;
        if (currentIndex > removedIndex) return currentIndex - 1;
        return Math.min(currentIndex, nextQueue.length - 1);
      });

      return nextQueue;
    });
  };

  useEffect(() => {
    if (isConfirmMessage(message)) {
      setHasQueueState(true);
      setRequestQueue((previousQueue) => {
        const snapshotQueue =
          message.queue?.length &&
          message.queue.every((item) => 'command' in item)
            ? message.queue
            : null;

        const nextQueue = snapshotQueue
          ? snapshotQueue.map((item, index) =>
              (message.restored && previousQueue.find((previous, previousIndex) =>
                getMessageKey(item, index) === getMessageKey(previous, previousIndex)
              )) || item,
            )
          : (() => {
              const next = [...previousQueue];
              const existingIndex = next.findIndex(
                (item) =>
                  item.command === message.command &&
                  isSameQueuedRequest(
                    item,
                    message.request.request_id,
                    message.tab,
                    getMessageRequestSource(message),
                  ),
              );
              if (existingIndex >= 0) {
                next[existingIndex] = message;
              } else {
                next.push(message);
              }
              return next;
            })();

        setSelectedIndex((currentIndex) => {
          if (snapshotQueue) {
            if (message.restored && previousQueue[currentIndex]) {
              const previousKey = getMessageKey(previousQueue[currentIndex], currentIndex);
              const restoredIndex = nextQueue.findIndex(
                (item, index) => getMessageKey(item, index) === previousKey,
              );
              if (restoredIndex >= 0) return restoredIndex;
            }
            return Math.max((message.queuePosition ?? 1) - 1, 0);
          }
          if (previousQueue.length === 0) {
            return 0;
          }
          return currentIndex;
        });

        return nextQueue;
      });
    } else {
      setRequestQueue([]);
      setSelectedIndex(0);
      setHasQueueState(false);
    }
  }, [message]);

  useEffect(() => {
    if (selectedIndex >= requestQueue.length && requestQueue.length > 0) {
      setSelectedIndex(requestQueue.length - 1);
    }
  }, [requestQueue, selectedIndex]);

  const afterCancel = (
    requestId: number,
    tab: number,
    source?: PendingRequestSource,
  ) => {
    const hasRemainingRequests = requestQueue.some(
      (item) => !isSameQueuedRequest(item, requestId, tab, source),
    );

    if (!hasRemainingRequests) {
      window.close();
      return;
    }

    removeRequestFromQueue(requestId, tab, source);
  };

  const closeFeedBackMessage = () => {
    const requestId =
      (feedBackMessage as any)?.msg?.request_id ??
      (feedBackMessage as any)?.msg?.data?.request_id;
    const tab = (feedBackMessage as any)?.msg?.tab;
    const source = (feedBackMessage as any)?.requestSource as
      | PendingRequestSource
      | undefined;

    if (requestId !== undefined && tab !== undefined) {
      const hasRemainingRequests = requestQueue.some(
        (item) => !isSameQueuedRequest(item, requestId, tab, source),
      );

      if (!hasRemainingRequests) {
        window.close();
        return;
      }

      removeRequestFromQueue(requestId, tab, source);
    } else if (!requestQueue.length) {
      window.close();
      return;
    }

    setFeedBackMessage(null);
  };

  const displayRequest = (displayedMessage: Props['message']) => {
    if (!('command' in displayedMessage)) {
      return <SignTransaction data={displayedMessage} />;
    }

    switch (displayedMessage.command) {
      case DialogCommand.SEND_DIALOG_CONFIRM:
      case DialogCommand.SEND_DIALOG_CONFIRM_EVM:
        return (
          <RequestConfirmation
            message={displayedMessage as HiveRequestMessage | EvmRequestMessage}
            afterCancel={(requestId, tab) =>
              afterCancel(
                requestId,
                tab,
                getMessageRequestSource(
                  displayedMessage as HiveRequestMessage | EvmRequestMessage,
                ),
              )
            }
            isActive={displayedMessage === queueItems[selectedIndex]}
            activationKey={`${selectedIndex}-${queuePosition}-${queueSize}`}
          />
        );
      case DialogCommand.ANONYMOUS_KEYLESS_OP:
        return (
          <KeylessUsernameComponent
            data={displayedMessage as KeylessUsernameMessage}
          />
        );
      case DialogCommand.SIGN_WITH_LEDGER:
        return <SignTransaction data={displayedMessage as any} />;
      case DialogCommand.ADD_ACCOUNT:
        return <AddAccountQR data={displayedMessage as AddAccountQRMessage} />;
      default:
        return <div>Default screen</div>;
    }
  };

  const displayFeedBackMessage = (
    feedbackMessage: ResultMessage | ErrorMessage,
  ) => {
    switch (feedbackMessage.command) {
      case DialogCommand.SEND_DIALOG_ERROR:
        return (
          <DialogError data={feedbackMessage} onClose={closeFeedBackMessage} />
        );

      case DialogCommand.ANSWER_REQUEST:
      case DialogCommand.ANSWER_EVM_REQUEST:
        return (
          <RequestResponse
            data={feedbackMessage}
            onClose={closeFeedBackMessage}
          />
        );
    }
  };

  const queueItems = isConfirmMessage(message)
    ? hasQueueState
      ? requestQueue
      : [message]
    : [message];
  const queueSize = queueItems.length;
  const queuePosition = queueSize > 1 ? selectedIndex + 1 : 1;

  return (
    <div className="dialog-confirmation-page">
      {queueSize > 1 && (
        <div className="multiple-page-container">
          {selectedIndex > 0 && (
            <SVGIcon
              className="previous-button"
              icon={SVGIcons.GLOBAL_ARROW_RIGHT}
              onClick={() => setSelectedIndex(selectedIndex - 1)}
            />
          )}
          {queuePosition} / {queueSize}
          {selectedIndex < queueItems.length - 1 && (
            <SVGIcon
              className="next-button"
              icon={SVGIcons.GLOBAL_ARROW_RIGHT}
              onClick={() => setSelectedIndex(selectedIndex + 1)}
            />
          )}
        </div>
      )}
      <div className="dialog-request-carousel">
        {queueItems.map((queuedMessage, index) => {
          const isActive = index === selectedIndex;

          return (
            <div
              key={getMessageKey(queuedMessage as Props['message'], index)}
              className={`dialog-request-slide ${
                isActive ? 'active' : 'inactive'
              }`}
              data-testid={`dialog-request-slide-${index}`}
              aria-hidden={!isActive}
              {...(!isActive ? { inert: '' } : {})}
              style={{
                transform: `translateX(${
                  index < selectedIndex
                    ? '-100%'
                    : index > selectedIndex
                    ? '100%'
                    : '0'
                })`,
              }}>
              {displayRequest(queuedMessage as Props['message'])}
            </div>
          );
        })}
      </div>
      {feedBackMessage && (
        <ModalPresentation
          onClose={closeFeedBackMessage}
          showOverlay={false}
          useBodyPortal
          containerClassName="dialog-feedback-modal">
          {displayFeedBackMessage(feedBackMessage)}
        </ModalPresentation>
      )}
    </div>
  );
};
