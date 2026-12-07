import React from 'react';
import ReactDOM from 'react-dom';
import { I18nProviderComponent } from 'src/common-ui/i18n/i18n-provider.component';
import App from './App';
import { LegacyWalletPicker } from '@dialog/evm/legacy-wallet-picker.component';
import './dialog.scss';

const pickerId = new URLSearchParams(window.location.search).get(
  'legacyWalletPicker',
);

ReactDOM.render(
  <I18nProviderComponent>
    {pickerId ? <LegacyWalletPicker pickerId={pickerId} /> : <App />}
  </I18nProviderComponent>,
  document.getElementById('root'),
);
