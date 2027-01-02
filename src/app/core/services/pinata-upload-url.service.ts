import { Injectable, inject } from '@angular/core';
import type { Functions } from 'firebase/functions';
import { EnvService } from './env.service';

/** Respuesta de la función `createPinataUploadUrl` (functions/src/index.ts). */
export interface PinataUploadUrl {
  /** URL de subida firmada: caduca en segundos y no necesita JWT. */
  url: string;
  /** MIME con el que hay que enviar el archivo (Pinata solo acepta ese). */
  mimeType: string;
}

/**
 * Sugiere recargar porque reintentar puede no bastar: hay navegadores que recuerdan que un
 * import() falló, y tras publicar una versión nueva los archivos de la anterior ya no existen.
 */
const FIREBASE_LOAD_ERROR =
  'No hay conexión con el servicio de subida. Revisa tu internet e inténtalo de nuevo; si sigue fallando, recarga la página.';

/**
 * Pide a la Cloud Function una URL de subida firmada de Pinata. Cada llamada lleva un token
 * de App Check de un solo uso, así que solo la app desplegada (o un navegador con token de
 * depuración registrado) puede obtenerla.
 *
 * Firebase se carga bajo demanda: no pesa en el bundle inicial ni se inicializa en los tests.
 */
@Injectable({ providedIn: 'root' })
export class PinataUploadUrlService {
  private readonly env = inject(EnvService);
  private functionsPromise: Promise<Functions> | null = null;

  async create(file: File): Promise<PinataUploadUrl> {
    const functions = await this.getFunctions();
    const { httpsCallable } = await import('firebase/functions');
    const callable = httpsCallable<{ fileName: string; fileSize: number }, PinataUploadUrl>(
      functions,
      'createPinataUploadUrl',
      { limitedUseAppCheckTokens: true },
    );

    try {
      const result = await callable({ fileName: file.name, fileSize: file.size });
      return result.data;
    } catch (e) {
      throw new Error(describeCallableError(e));
    }
  }

  private getFunctions(): Promise<Functions> {
    this.functionsPromise ??= this.initFirebase().catch((e) => {
      // Sin esto, el fallo quedaría guardado y toda subida posterior fallaría hasta recargar.
      // Repetir la inicialización es seguro: Firebase reutiliza la app y App Check ya creados.
      this.functionsPromise = null;
      console.error('[Firebase] Initialization failed:', e);
      throw new Error(FIREBASE_LOAD_ERROR);
    });
    return this.functionsPromise;
  }

  private async initFirebase(): Promise<Functions> {
    const [{ initializeApp }, { initializeAppCheck, ReCaptchaEnterpriseProvider }, { getFunctions }] =
      await Promise.all([import('firebase/app'), import('firebase/app-check'), import('firebase/functions')]);

    const app = initializeApp(this.env.firebase);

    // En localhost reCAPTCHA no puede dar fe de la app: se usa un token de depuración que se
    // registra en Firebase Console → App Check → Administrar tokens de depuración.
    if (this.env.appCheckDebugToken) {
      (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        this.env.appCheckDebugToken;
    }

    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(this.env.recaptchaEnterpriseSiteKey),
      isTokenAutoRefreshEnabled: true,
    });

    return getFunctions(app, this.env.functionsRegion);
  }
}

function describeCallableError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code === 'functions/unauthenticated' || code === 'functions/permission-denied') {
    return 'La app no pudo verificarse con App Check. Recarga la página e intenta de nuevo.';
  }
  return e instanceof Error ? e.message : String(e);
}
