// Plantilla para el build de producción (Sepolia). Cópiala a environment.ts (ignorado por git):
//   cp src/environments/environment.example.ts src/environments/environment.ts
export const environment = {
  contractAddress: '0xD54baC82fEDC77c1f74DDC4137A36398694F14CA' as `0x${string}`,
  rpcUrl: 'https://sepolia.infura.io/v3/YOUR_INFURA_PROJECT_ID',
  chainId: 11155111,
  // Configuración web de Firebase: Console → Configuración del proyecto → Tus apps → Web.
  firebase: {
    apiKey: 'YOUR_FIREBASE_API_KEY',
    authDomain: 'alejandria-web.firebaseapp.com',
    projectId: 'alejandria-web',
    appId: 'YOUR_FIREBASE_APP_ID',
  },
  // Clave de sitio de reCAPTCHA Enterprise registrada en App Check.
  recaptchaEnterpriseSiteKey: '6LeqNlEuAAAAAKbtmU0ecmeUq8JQyhmPAbPi21Xs',
  functionsRegion: 'us-central1',
  pinataGatewayUrl: 'https://gateway.pinata.cloud/ipfs',
};
