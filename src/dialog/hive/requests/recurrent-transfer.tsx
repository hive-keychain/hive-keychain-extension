import {
  RequestId,
  RequestRecurrentTransfer,
} from '@interfaces/keychain.interface';
import { Rpc } from '@interfaces/rpc.interface';
import React from 'react';
import AmountWithLogo from 'src/common-ui/amount-with-logo/amount-with-logo';
import { SVGIcons } from 'src/common-ui/icons.enum';
import { Separator } from 'src/common-ui/separator/separator.component';
import UsernameWithAvatar from 'src/common-ui/username-with-avatar/username-with-avatar';
import RequestItem from 'src/dialog/components/request-item/request-item';
import Operation from 'src/dialog/hive/operation/operation';
import { useAnonymousRequest } from 'src/dialog/hooks/anonymous-requests';
import { useTransferCheck } from 'src/dialog/hooks/transfer-check';
import CurrencyUtils from 'src/popup/hive/utils/currency.utils';
import FormatUtils from 'src/utils/format.utils';

import { I18nUtils } from 'src/utils/i18n.utils';
type Props = {
  data: RequestRecurrentTransfer & RequestId;
  domain: string;
  tab: number;
  rpc: Rpc;
  accounts?: string[];
  afterCancel: (requestId: number, tab: number) => void;
};

const RecurrentTransfer = (props: Props) => {
  const { data, accounts, rpc } = props;
  const { memo } = data;
  const anonymousProps = useAnonymousRequest(data, accounts);
  const header = useTransferCheck(data, rpc);
  const currencyLabel = CurrencyUtils.getCurrencyLabel(
    data.currency,
    rpc.testnet,
  );
  let memoField = memo;
  if (memo.length) {
    if (memo.startsWith('#')) {
      memoField = `${memo} (${I18nUtils.getMessage('popup_encrypted')})`;
    }
  } else {
    memoField = I18nUtils.getMessage('popup_empty');
  }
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

  const getRecurrence = () => {
    const days = Math.floor(data.recurrence / 24);
    const hours = data.recurrence % 24;
    let recurrenceString;
    if (!days) {
      recurrenceString = I18nUtils.getMessage('dialog_recurrence_hours', [
        hours + '',
      ]);
    } else {
      if (!hours) {
        recurrenceString = I18nUtils.getMessage('dialog_recurrence_days', [
          days + '',
        ]);
      } else {
        recurrenceString = I18nUtils.getMessage(
          'dialog_recurrence_days_hours',
          [days + '', hours + ''],
        );
      }
    }
    return recurrenceString;
  };
  return (
    <Operation
      title={I18nUtils.getMessage('dialog_title_recurrent_transfer')}
      header={header}
      redHeader
      {...anonymousProps}
      {...props}>
      {renderUsername()}
      <UsernameWithAvatar title="dialog_to" username={data.to} />
      <Separator type={'horizontal'} fullSize />
      <AmountWithLogo
        title="dialog_amount"
        amount={FormatUtils.formatCurrencyValue(data.amount)}
        symbol={currencyLabel}
        icon={
          currencyLabel === 'HIVE'
            ? SVGIcons.WALLET_HIVE_LOGO
            : SVGIcons.WALLET_HBD_LOGO
        }
      />
      <Separator type={'horizontal'} fullSize />

      {data.memo && data.memo.length ? (
        <>
          <RequestItem title="dialog_memo" content={`${memoField}`} />
          <Separator type={'horizontal'} fullSize />
        </>
      ) : (
        <></>
      )}
      <RequestItem title="dialog_recurrence" content={getRecurrence()} />
      <Separator type={'horizontal'} fullSize />
      <RequestItem
        title="dialog_executions"
        content={I18nUtils.getMessage('dialog_executions_times', [
          data.executions + '',
        ])}
      />
      {data.pair_id ? (
        <>
          <Separator type={'horizontal'} fullSize />
          <RequestItem title="dialog_pair_id" content={data.pair_id + ''} />
        </>
      ) : (
        <></>
      )}
    </Operation>
  );
};

export default RecurrentTransfer;
