// Plantilla para `ng serve` (nodo local de Hardhat). Cópiala a environment.development.ts (ignorado por git):
//   cp src/environments/environment.development.example.ts src/environments/environment.development.ts
export const environment = {
  contractAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`, // primer deploy en Hardhat
  rpcUrl: 'http://127.0.0.1:8545',
  chainId: 31337,
  // Configuración web de Firebase: Console → Configuración del proyecto → Tus apps → Web.
  firebase: {
    apiKey: 'YOUR_FIREBASE_API_KEY',
    authDomain: 'alejandria-web.firebaseapp.com',
    projectId: 'alejandria-web',
    appId: 'YOUR_FIREBASE_APP_ID',
  },
  // Clave de sitio de reCAPTCHA Enterprise registrada en App Check.
  recaptchaEnterpriseSiteKey: 'YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY',
  functionsRegion: 'us-central1',
  // Token de depuración de App Check para localhost: `true` imprime uno en la consola del
  // navegador; regístralo en Console → App Check → Administrar tokens de depuración y pégalo aquí.
  appCheckDebugToken: true as boolean | string,
  pinataGatewayUrl: 'https://gateway.pinata.cloud/ipfs',
};
