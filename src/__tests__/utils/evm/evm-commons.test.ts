import {
  evmChainIdToDecimalPathSegment,
  normalizeEvmChainIdInput,
} from 'hive-keychain-commons/lib/evm/chain-id.utils';
import {
  EVM_ACCOUNT_DERIVATION_BASE_PATH,
  getEvmAccountDerivationPath,
  getNextEvmAccountDerivationIndex,
} from 'hive-keychain-commons/lib/evm/derivation-path.utils';
import {
  areEvmAccountsEqual,
  areEvmChainIdsEqual,
  normalizeEvmAccounts,
} from 'src/utils/evm-provider-value.utils';
import { EvmSignatureBindingUtils } from 'src/utils/evm/evm-signature-binding.utils';

describe('shared EVM values', () => {
  it('deduplicates case variants and preserves the order of distinct accounts', () => {
    expect(normalizeEvmAccounts(['0xAbC', '0xDeF', '0xABC', '', null])).toEqual(
      ['0xabc', '0xdef'],
    );
    expect(areEvmAccountsEqual(['0xAbC', '0xDeF'], ['0xabc', '0xdef'])).toBe(
      true,
    );
    expect(areEvmAccountsEqual(['0xAbC', '0xDeF'], ['0xdef', '0xabc'])).toBe(
      false,
    );
  });

  it('keeps provider equality, settings input, and Light Node paths distinct', () => {
    expect(areEvmChainIdsEqual('0xA', '0xa')).toBe(true);
    expect(areEvmChainIdsEqual('0x0a', '0xa')).toBe(false);
    expect(EvmSignatureBindingUtils.compareChainIds('0x0a', '10')).toBe(
      'match',
    );
    expect(normalizeEvmChainIdInput(' 0010 ')).toBe('0xa');
    expect(() => normalizeEvmChainIdInput('0X0A')).toThrow('invalid_chain_id');
    expect(evmChainIdToDecimalPathSegment('0X0A')).toBe('10');
  });

  it('preserves the software wallet path and appends past the highest index', () => {
    expect(EVM_ACCOUNT_DERIVATION_BASE_PATH).toBe("44'/60'/0'/0");
    expect(getEvmAccountDerivationPath(0)).toBe("44'/60'/0'/0/0");
    expect(getNextEvmAccountDerivationIndex([3, 0, 1])).toBe(4);
    expect(getEvmAccountDerivationPath(4)).toBe("44'/60'/0'/0/4");
    expect(getNextEvmAccountDerivationIndex([])).toBe(1);
  });
});
