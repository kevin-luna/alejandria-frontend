import { Injectable, inject } from '@angular/core';
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  defineChain,
  parseEventLogs,
  SwitchChainError,
  type Hash,
} from 'viem';
import { EnvService } from './env.service';
import { MetaMaskService } from './metamask.service';
import { ALEJANDRIA_ABI } from '../models/contract-abi';
import type { Publication } from '../models/publication.model';

export interface RegisterParams {
  title: string;
  authorNames: string[];
  authorAddresses: `0x${string}`[];
  pubType: number;
  contentHash: `0x${string}`;
  institution: string;
  doi: string;
  ipfsHash: string;
}

export interface RegisterResult {
  txHash: Hash;
  publicationId: bigint | null;
  registrationDate: Date;
}

/** Pasos de `register` que se pueden mostrar al usuario. */
export type RegisterStep = 'awaiting-wallet' | 'simulating' | 'mining';

/**
 * Indica si MetaMask falló porque no tiene la red (código 4902). MetaMask móvil lo envuelve en un
 * error interno (-32603) y deja el original en `data.originalError`; viem lo guarda en `cause`.
 */
function isUnknownChainError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, cause, data } = error as {
    code?: unknown;
    cause?: unknown;
    data?: { originalError?: unknown };
  };
  return (
    code === SwitchChainError.code ||
    isUnknownChainError(cause) ||
    isUnknownChainError(data?.originalError)
  );
}

@Injectable({ providedIn: 'root' })
export class ContractService {
  private readonly env = inject(EnvService);
  private readonly metamask = inject(MetaMaskService);

  private readonly chain = defineChain({
    id: this.env.chainId,
    name: this.env.networkName,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: {
      default: { http: [this.env.rpcUrl] },
    },
  });

  private readonly publicClient = createPublicClient({
    chain: this.chain,
    transport: http(this.env.rpcUrl),
  });

  private getWalletClient() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const eth = (window as any).ethereum;
    if (!eth) throw new Error('MetaMask no detectado. Instala la extensión del navegador.');
    return createWalletClient({ chain: this.chain, transport: custom(eth) });
  }

  async getPublication(id: bigint): Promise<Publication> {
    const result = await this.publicClient.readContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'getPublication',
      args: [id],
    });
    return result as unknown as Publication;
  }

  async getByHash(contentHash: `0x${string}`): Promise<Publication> {
    const result = await this.publicClient.readContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'getByHash',
      args: [contentHash],
    });
    return result as unknown as Publication;
  }

  async getByDoi(doi: string): Promise<Publication> {
    const result = await this.publicClient.readContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'getByDoi',
      args: [doi],
    });
    return result as unknown as Publication;
  }

  async getTotalPublications(): Promise<bigint> {
    const result = await this.publicClient.readContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'totalPublications',
    });
    return result as bigint;
  }

  /**
   * @param onStep Se llama al empezar cada paso. `awaiting-wallet` ocurre dos veces: al cambiar
   * de red y al firmar la transacción.
   */
  async register(params: RegisterParams, onStep?: (step: RegisterStep) => void): Promise<RegisterResult> {
    const account = this.metamask.account();
    if (!account) throw new Error('Conecta tu wallet antes de registrar.');

    const args = [{
      title: params.title,
      authorNames: params.authorNames,
      authorAddresses: params.authorAddresses,
      pubType: params.pubType,
      contentHash: params.contentHash,
      institution: params.institution,
      doi: params.doi,
      ipfsHash: params.ipfsHash,
    }] as const;

    const wallet = this.getWalletClient();

    // Switch to the target chain first, before simulate or write
    onStep?.('awaiting-wallet');
    try {
      await wallet.switchChain({ id: this.chain.id });
    } catch (e) {
      // Any other failure (e.g. the user rejected the switch) must not trigger a second prompt
      if (!isUnknownChainError(e)) throw e;
      // Chain not yet in MetaMask — add it (MetaMask will also prompt to switch)
      await wallet.addChain({ chain: this.chain });
    }

    // Simulate to surface contract errors before spending gas
    onStep?.('simulating');
    await this.publicClient.simulateContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'register',
      args,
      account,
    });

    onStep?.('awaiting-wallet');
    const txHash = await wallet.writeContract({
      address: this.env.contractAddress,
      abi: ALEJANDRIA_ABI,
      functionName: 'register',
      account,
      args,
    });

    onStep?.('mining');

    const receipt = await this.publicClient.waitForTransactionReceipt({ hash: txHash });

    let publicationId: bigint | null = null;
    try {
      const logs = parseEventLogs({
        abi: ALEJANDRIA_ABI,
        eventName: 'PublicationRegistered',
        logs: receipt.logs,
      });
      if (logs.length > 0) {
        publicationId = (logs[0].args as { id: bigint }).id ?? null;
      }
    } catch {
      // ID extraction is best-effort
    }

    const registrationDate = await this.getRegistrationDate(receipt.blockNumber, publicationId);

    return { txHash, publicationId, registrationDate };
  }

  private async getRegistrationDate(blockNumber: bigint, publicationId: bigint | null): Promise<Date> {
    try {
      const block = await this.publicClient.getBlock({ blockNumber });
      return new Date(Number(block.timestamp) * 1000);
    } catch {
      // fallback abajo
    }
    if (publicationId !== null) {
      try {
        const pub = await this.getPublication(publicationId);
        return new Date(Number(pub.registrationDate) * 1000);
      } catch {
        // fallback abajo
      }
    }
    return new Date();
  }
}
