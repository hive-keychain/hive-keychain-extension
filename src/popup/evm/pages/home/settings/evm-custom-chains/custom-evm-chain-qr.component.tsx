import { EvmScreen } from '@popup/evm/reference-data/evm-screen.enum';
import { encodeCustomEvmChainQr } from '@popup/evm/utils/evm-chain-qr-export.utils';
import { setTitleContainerProperties } from '@popup/multichain/actions/title-container.actions';
import { EvmChain } from '@popup/multichain/interfaces/chains.interface';
import { RootState } from '@popup/multichain/store';
import React, { useEffect, useMemo } from 'react';
import QRCode from 'react-qr-code';
import { ConnectedProps, connect } from 'react-redux';
import { I18nUtils } from 'src/utils/i18n.utils';
import './custom-evm-chain-qr.component.scss';

const CustomEvmChainQr = ({
  navigationParams,
  setTitleContainerProperties,
}: PropsFromRedux) => {
  const chain = navigationParams?.chain;

  useEffect(() => {
    setTitleContainerProperties({
      title: 'evm_custom_chains_view_qr',
      isBackButtonEnabled: true,
    });
  }, [setTitleContainerProperties]);

  const url = useMemo(() => {
    if (!chain?.isCustom) return null;
    try {
      return encodeCustomEvmChainQr(chain);
    } catch {
      return null;
    }
  }, [chain]);

  return (
    <div
      data-testid={`${EvmScreen.EVM_CUSTOM_CHAIN_QR}-page`}
      className="custom-evm-chain-qr">
      {!url ? (
        <div className="custom-evm-chain-qr__empty">
          {I18nUtils.getMessage('evm_custom_chains_qr_invalid')}
        </div>
      ) : (
        <div className="custom-evm-chain-qr__card">
          <div className="custom-evm-chain-qr__name">{chain?.name}</div>
          <QRCode
            data-testid="evm-custom-chain-qrcode"
            size={240}
            value={url}
            bgColor="var(--qrcode-background-color)"
            fgColor="var(--qrcode-foreground-color)"
          />
        </div>
      )}
    </div>
  );
};

const mapStateToProps = (state: RootState) => ({
  navigationParams: state.navigation.stack[0]?.params as
    | { chain?: EvmChain }
    | undefined,
});

const connector = connect(mapStateToProps, {
  setTitleContainerProperties,
});
type PropsFromRedux = ConnectedProps<typeof connector>;

export const CustomEvmChainQrComponent = connector(CustomEvmChainQr);
