import { isEvmRpcInfrastructureFailure } from '@popup/evm/utils/evm-rpc.utils';

describe('RPC failover classification', () => {
  it.each([
    [undefined, false],
    [null, false],
    ['opaque rejection', true],
    [{ code: 'SERVER_ERROR' }, true],
    [{ message: 'HTTP 429' }, true],
    [{ shortMessage: 'Socket disconnected' }, true],
    [{ code: 'CALL_EXCEPTION', message: 'execution reverted' }, false],
    [{ code: 'ACTION_REJECTED' }, false],
    [{}, false],
  ] as const)('preserves the recovery decision for %j', (error, expected) => {
    expect(isEvmRpcInfrastructureFailure(error)).toBe(expected);
  });
});
