import { Screen } from '@interfaces/screen.interface';
import { setEvmAccounts } from '@popup/evm/actions/accounts.actions';
import { loadEvmActiveAccount } from '@popup/evm/actions/active-account.actions';
import {
  EvmAccount,
  EvmAccountSource,
} from '@popup/evm/interfaces/wallet.interface';
import { EvmAccountUtils } from '@popup/evm/utils/evm-account.utils';
import { EvmLightNodeUtils } from '@popup/evm/utils/evm-light-node.utils';
import { ChainUtils } from '@popup/multichain/utils/chain.utils';
import { EvmWalletSetupTabUtils } from '@popup/evm/utils/evm-wallet-setup-tab.utils';
import { EvmWalletUtils } from '@popup/evm/utils/wallet.utils';
import {
  addToLoadingList,
  removeFromLoadingList,
} from '@popup/multichain/actions/loading.actions';
import { setActiveAccountType } from '@popup/multichain/actions/active-account-type.actions';
import { setErrorMessage } from '@popup/multichain/actions/message.actions';
import { navigateTo } from '@popup/multichain/actions/navigation.actions';
import {
  resetTitleContainerProperties,
  setTitleContainerProperties,
} from '@popup/multichain/actions/title-container.actions';
import {
  ChainType,
  EvmChain,
} from '@popup/multichain/interfaces/chains.interface';
import { RootState } from '@popup/multichain/store';
import { HDNodeWallet } from 'ethers';
import React, { useEffect, useRef, useState } from 'react';
import { ConnectedProps, connect } from 'react-redux';
import { FormContainer } from 'src/common-ui/_containers/form-container/form-container.component';
import ButtonComponent from 'src/common-ui/button/button.component';
import { CheckboxPanelComponent } from 'src/common-ui/checkbox/checkbox-panel/checkbox-panel.component';
import { InputType } from 'src/common-ui/input/input-type.enum';
import InputComponent from 'src/common-ui/input/input.component';
import { ResultMessagePageComponent } from 'src/common-ui/result-message-page/result-message-page.component';
import { MathUtils } from 'src/utils/math.utils';

import { GuidedTourUtils } from 'src/utils/guided-tour.utils';
import { I18nUtils } from 'src/utils/i18n.utils';
const EVM_CREATE_WALLET_LOADING_OPERATION = 'html_popup_evm_creating_wallet';

const CreateNewWalletVerification = ({
  navigateTo,
  setTitleContainerProperties,
  resetTitleContainerProperties,
  setErrorMessage,
  loadEvmActiveAccount,
  wallet,
  mk,
  chain,
  setEvmAccounts,
  setActiveAccountType,
  accounts,
  addToLoadingList,
  removeFromLoadingList,
}: PropsType) => {
  const [hiddenWordIndexes, setHiddenWordIndexes] = useState<number[]>([]);
  const [currentWord, setCurrentWord] = useState('');
  const [currentWordIndex, setCurrentWordIndex] = useState(0);
  const [words, setWords] = useState<string[]>([]);
  const missingWordsInput = useRef<HTMLInputElement | null>(null);

  const [allWordsVerified, setAllWordsVerified] = useState(false);
  const [safelyCopied, setSafelyCopied] = useState(false);
  const [notPrimaryStorageUnderstanding, setNotPrimaryStorageUnderstanding] =
    useState(false);

  const [nickname, setNickname] = useState<string>(() =>
    EvmAccountUtils.getDefaultSeedName(accounts),
  );
  const [isWalletCreatedSuccessfully, setIsWalletCreatedSuccessfully] =
    useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setTitleContainerProperties({
      title: 'html_popup_evm_create_wallet_verification_title',
      isBackButtonEnabled: true,
      isCloseButtonDisabled: true,
    });

    const listLength = wallet.mnemonic!.phrase.split(' ').length;
    const randoms = MathUtils.generateOrderedRandomWithoutDuplicates(
      0,
      listLength - 1,
      3,
    );
    setHiddenWordIndexes(randoms);
    if (wallet.mnemonic) {
      const displayedWords = wallet.mnemonic?.phrase
        .split(' ')
        .map((w, index) => {
          return randoms.includes(index) ? '' : w;
        });
      setWords(displayedWords);
    }
  }, []);

  useEffect(() => {
    if (missingWordsInput && missingWordsInput.current)
      missingWordsInput.current.focus();
  }, [missingWordsInput]);

  const submitForm = async (): Promise<void> => {
    if (!safelyCopied || !notPrimaryStorageUnderstanding) {
      setErrorMessage('html_popup_evm_create_wallet_condition_missing');
      return;
    }

    setIsSubmitting(true);
    addToLoadingList(
      EVM_CREATE_WALLET_LOADING_OPERATION,
      undefined,
      undefined,
      true,
    );
    try {
      const account: EvmAccount = {
        id: wallet.index,
        path: wallet.path!,
        wallet: wallet,
        seedId: 0,
        source: EvmAccountSource.SEED,
      };
      await EvmWalletUtils.addSeedAndAccounts(wallet, [account], mk, nickname);

      await ChainUtils.addChainToSetupChains(chain);
      await EvmLightNodeUtils.reconcileRegistrationState();

      const rebuiltAccounts =
        await EvmWalletUtils.rebuildAccountsFromLocalStorage(mk);
      const createdAccount = rebuiltAccounts[0];
      if (!createdAccount) {
        setErrorMessage('html_popup_create_account_failed');
        return;
      }

      await GuidedTourUtils.requestAddEvmChainsTour();
      setEvmAccounts(rebuiltAccounts);
      setActiveAccountType(ChainType.EVM);

      if (EvmWalletSetupTabUtils.shouldShowDetachedTabCreationSuccess()) {
        resetTitleContainerProperties();
        setIsWalletCreatedSuccessfully(true);
        void loadEvmActiveAccount(chain, createdAccount.wallet);
        return;
      }

      navigateTo(Screen.HOME_PAGE, true);
      void loadEvmActiveAccount(chain, createdAccount.wallet);
    } catch {
      setErrorMessage('html_popup_create_account_failed');
    } finally {
      removeFromLoadingList(EVM_CREATE_WALLET_LOADING_OPERATION);
      setIsSubmitting(false);
    }
  };

  const handleCloseDetachedTabAfterSuccess = (): void => {
    EvmWalletSetupTabUtils.closeDetachedExtensionTab();
  };

  const verifyWord = () => {
    const newWords = [...words];
    if (
      wallet.mnemonic?.phrase.split(' ')[
        hiddenWordIndexes[currentWordIndex]
      ] === currentWord
    ) {
      newWords[hiddenWordIndexes[currentWordIndex]] = currentWord;
      setWords(newWords);
      setCurrentWord('');
      setCurrentWordIndex((old) => old + 1);
      setAllWordsVerified(currentWordIndex >= hiddenWordIndexes.length - 1);
    } else {
      setErrorMessage(
        'html_popup_evm_create_wallet_verification_verify_word_error',
      );
    }
  };

  if (isWalletCreatedSuccessfully) {
    return (
      <div
        data-testid={`${Screen.CREATE_EVM_WALLET_VERIFICATION}-success-page`}
        className="create-new-wallet-verification-page">
        <ResultMessagePageComponent
          type="success"
          title="html_popup_evm_create_wallet_success_title"
          message="html_popup_evm_create_wallet_success_message"
          onClose={handleCloseDetachedTabAfterSuccess}
        />
      </div>
    );
  }

  return (
    <div
      data-testid={`${Screen.CREATE_EVM_WALLET_VERIFICATION}-page`}
      className="create-new-wallet-verification-page">
      <FormContainer>
        <div className="caption">
          {I18nUtils.getMessage(
            'html_popup_evm_create_wallet_verification_caption',
          )}
        </div>
        <InputComponent
          value={nickname}
          onChange={setNickname}
          type={InputType.TEXT}
          label="evm_seed_nickname"
          placeholder="evm_seed_nickname"
        />
        <div className="mnemonic-container">
          <div className={`words-container`}>
            {hiddenWordIndexes.length &&
              words.length > 0 &&
              words.map((word, index) => (
                <div
                  className={`word-card ${
                    hiddenWordIndexes.includes(index) && word.length === 0
                      ? 'empty'
                      : ''
                  } ${
                    hiddenWordIndexes.includes(index) && word.length > 0
                      ? 'filled'
                      : ''
                  } `}
                  key={`word-card-${index}`}>
                  <span className="number">{index + 1}</span>
                  {word}
                </div>
              ))}
          </div>
        </div>
        {!allWordsVerified && (
          <InputComponent
            ref={missingWordsInput}
            value={currentWord}
            onChange={setCurrentWord}
            onEnterPress={() => verifyWord()}
            onBlur={() => verifyWord()}
            label={I18nUtils.getMessage(
              'html_popup_evm_create_wallet_verification_enter_word',
              [(hiddenWordIndexes[currentWordIndex] + 1).toString()],
            )}
            skipLabelTranslation
            type={InputType.TEXT}
          />
        )}
        {allWordsVerified && (
          <>
            <CheckboxPanelComponent
              title="html_popup_evm_create_wallet_safely_copied_seed"
              checked={safelyCopied}
              onChange={() => {
                setSafelyCopied(!safelyCopied);
              }}></CheckboxPanelComponent>
            <CheckboxPanelComponent
              title="html_popup_evm_create_wallet_storage_understanding"
              checked={notPrimaryStorageUnderstanding}
              onChange={() => {
                setNotPrimaryStorageUnderstanding(
                  !notPrimaryStorageUnderstanding,
                );
              }}></CheckboxPanelComponent>
          </>
        )}
        <div className="fill-space"></div>
        {allWordsVerified && (
          <ButtonComponent
            dataTestId="submit-button"
            label={'popup_html_submit'}
            onClick={submitForm}
            disabled={isSubmitting}
          />
        )}
      </FormContainer>
    </div>
  );
};

const mapStateToProps = (state: RootState) => {
  return {
    wallet: state.navigation.stack[0].params as HDNodeWallet,
    mk: state.mk,
    activeAccount: state.evm.activeAccount,
    chain: state.chain as EvmChain,
    accounts: state.evm.accounts,
  };
};

const connector = connect(mapStateToProps, {
  navigateTo,
  setTitleContainerProperties,
  resetTitleContainerProperties,
  setErrorMessage,
  setEvmAccounts,
  setActiveAccountType,
  loadEvmActiveAccount,
  addToLoadingList,
  removeFromLoadingList,
});
type PropsType = ConnectedProps<typeof connector>;

export const CreateNewWalletVerificationComponent = connector(
  CreateNewWalletVerification,
);
