// Plantilla para `ng serve` (nodo local de Hardhat). Cópiala a environment.development.ts (ignorado por git):
//   cp src/environments/environment.development.example.ts src/environments/environment.development.ts
export const environment = {
  production: false,
  contractAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`, // primer deploy en Hardhat
  rpcUrl: 'http://127.0.0.1:8545',
  chainId: 31337,
  pinataJwt: 'YOUR_PINATA_JWT',
  pinataGatewayUrl: 'https://gateway.pinata.cloud/ipfs',
};
