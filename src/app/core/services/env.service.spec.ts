import { TestBed } from '@angular/core/testing';
import { EnvService } from './env.service';

const UNKNOWN_CHAIN_ID = 999_999;

/** `chainId` sale de `environment`; se sustituye en la instancia para probar otras redes. */
function serviceWithChainId(chainId: number): EnvService {
  return Object.assign(TestBed.inject(EnvService), { chainId });
}

describe('EnvService › redes', () => {
  it.each([
    [1, 'Ethereum'],
    [11155111, 'Sepolia'],
    [17000, 'Holesky'],
    [31337, 'Localhost'],
    [UNKNOWN_CHAIN_ID, 'Custom Network'],
  ])('networkName con la red %i es "%s"', (chainId, expected) => {
    expect(serviceWithChainId(chainId).networkName).toBe(expected);
  });

  it.each([
    [1, 'https://etherscan.io'],
    [11155111, 'https://sepolia.etherscan.io'],
    [17000, 'https://holesky.etherscan.io'],
    [31337, ''],
    [UNKNOWN_CHAIN_ID, ''],
  ])('explorerUrl con la red %i es "%s"', (chainId, expected) => {
    expect(serviceWithChainId(chainId).explorerUrl).toBe(expected);
  });

  it.each([
    [1, '0x1'],
    [11155111, '0xaa36a7'],
    [31337, '0x7a69'],
  ])('chainIdHex convierte %i en "%s"', (chainId, expected) => {
    expect(serviceWithChainId(chainId).chainIdHex).toBe(expected);
  });

  it.each([
    [31337, true],
    [31336, false],
    [31338, false],
    [1, false],
    [11155111, false],
  ])('isLocalNetwork con la red %i es %s', (chainId, expected) => {
    expect(serviceWithChainId(chainId).isLocalNetwork).toBe(expected);
  });
});
