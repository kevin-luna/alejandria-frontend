// Plantilla para el build de producción (Sepolia). Cópiala a environment.ts (ignorado por git):
//   cp src/environments/environment.example.ts src/environments/environment.ts
export const environment = {
  production: true,
  contractAddress: '0xD54baC82fEDC77c1f74DDC4137A36398694F14CA' as `0x${string}`,
  rpcUrl: 'https://sepolia.infura.io/v3/YOUR_INFURA_PROJECT_ID',
  chainId: 11155111,
  pinataJwt: 'YOUR_PINATA_JWT',
  pinataGatewayUrl: 'https://gateway.pinata.cloud/ipfs',
};
