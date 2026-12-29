import {
  KeychainKeyTypesLC,
  RequestId,
  RequestSignBuffer,
} from '@interfaces/keychain.interface';
import { Rpc } from '@interfaces/rpc.interface';
import React from 'react';
import { Separator } from 'src/common-ui/separator/separator.component';
import UsernameWithAvatar from 'src/common-ui/username-with-avatar/username-with-avatar';
import RequestItem from 'src/dialog/components/request-item/request-item';
import Operation from 'src/dialog/hive/operation/operation';
import { useAnonymousRequest } from 'src/dialog/hooks/anonymous-requests';
import { SignBufferMessageUtils } from 'src/utils/sign-buffer-message.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
type Props = {
  data: RequestSignBuffer & RequestId;
  domain: string;
  tab: number;
  rpc: Rpc;
  accounts?: string[];
  afterCancel: (requestId: number, tab: number) => void;
};

const SignBuffer = (props: Props) => {
  const { data, domain, accounts, rpc } = props;
  const anonymousProps = useAnonymousRequest(data, accounts);
  const isTransactionMessage = SignBufferMessageUtils.isHiveTransactionMessage(
    data.message,
    rpc,
  );
  const decodedTransaction =
    SignBufferMessageUtils.decodeHiveTransactionMessage(data.message, rpc);
  const decodedTransactionContent = decodedTransaction
    ? JSON.stringify(decodedTransaction, undefined, 2)
    : undefined;
  const renderUsername = () => {
    return !accounts && data.username ? (
      <>
        <UsernameWithAvatar title={'dialog_account'} username={data.username} />
        <Separator type={'horizontal'} fullSize />
      </>
    ) : (
      <></>
    );
  };
  return (
    <Operation
      title={
        isTransactionMessage
          ? I18nUtils.getMessage('dialog_title_sign_tx')
          : data.title || I18nUtils.getMessage('dialog_title_sign')
      }
      header={
        isTransactionMessage
          ? I18nUtils.getMessage('dialog_sign_buffer_transaction_warning')
          : data.username
            ? I18nUtils.getMessage('dialog_desc_sign', [
                domain,
                data.method.toLowerCase(),
                data.username,
              ])
            : I18nUtils.getMessage('dialog_desc_user_unknown', [
                domain,
                data.method.toLowerCase(),
              ])
      }
      redHeader={isTransactionMessage}
      checkboxLabelOverride={I18nUtils.getMessage('dialog_no_prompt_verify', [
        data.username!,
        domain,
      ])}
      canWhitelist={
        data.method.toLowerCase() !== KeychainKeyTypesLC.active &&
        !isTransactionMessage
      }
      {...props}
      {...anonymousProps}>
      {renderUsername()}
      {decodedTransactionContent ? (
        <>
          <RequestItem title="dialog_key" content={data.method} />
          <Separator type={'horizontal'} fullSize />
          <div className="sign-buffer-decoded-transaction">
            <div className="label">{I18nUtils.getMessage('dialog_tx')}</div>
            <pre>{decodedTransactionContent}</pre>
          </div>
        </>
      ) : (
        <RequestItem
          title="dialog_message"
          content={
            data.message.length > 500
              ? data.message.substring(0, 500) + ' ...'
              : data.message
          }
        />
      )}
    </Operation>
  );
};

export default SignBuffer;
