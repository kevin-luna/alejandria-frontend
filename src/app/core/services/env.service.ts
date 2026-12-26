import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class EnvService {
  readonly contractAddress: `0x${string}` = environment.contractAddress;
  readonly rpcUrl: string = environment.rpcUrl;
  readonly chainId: number = environment.chainId;
  readonly pinataGatewayUrl: string = environment.pinataGatewayUrl;
  /** Configuración web de Firebase (pública por diseño: no es un secreto). */
  readonly firebase = environment.firebase;
  readonly recaptchaEnterpriseSiteKey: string = environment.recaptchaEnterpriseSiteKey;
  readonly functionsRegion: string = environment.functionsRegion;
  /** `true` (genera uno nuevo) o un token ya registrado; solo para desarrollo local. */
  readonly appCheckDebugToken: boolean | string =
    (environment as { appCheckDebugToken?: boolean | string }).appCheckDebugToken ?? false;

  /** Nodo local de Hardhat (solo desarrollo). */
  get isLocalNetwork(): boolean {
    return this.chainId === 31337;
  }

  get networkName(): string {
    const names: Record<number, string> = {
      1:        'Ethereum',
      11155111: 'Sepolia',
      17000:    'Holesky',
      31337:    'Localhost',
    };
    return names[this.chainId] ?? 'Custom Network';
  }

  get chainIdHex(): `0x${string}` {
    return `0x${this.chainId.toString(16)}`;
  }

  get explorerUrl(): string {
    const explorers: Record<number, string> = {
      1:        'https://etherscan.io',
      11155111: 'https://sepolia.etherscan.io',
      17000:    'https://holesky.etherscan.io',
    };
    return explorers[this.chainId] ?? '';
  }
}
