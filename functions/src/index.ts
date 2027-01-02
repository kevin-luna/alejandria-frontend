import { initializeApp } from 'firebase-admin/app';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp();

/**
 * JWT de Pinata con el permiso `org:files:write`. Vive en Secret Manager, nunca en el bundle:
 *   firebase functions:secrets:set PINATA_JWT
 */
const PINATA_JWT = defineSecret('PINATA_JWT');

const PINATA_SIGN_URL = 'https://uploads.pinata.cloud/v3/files/sign';

/** Segundos que la URL firmada sirve para subir. Basta para empezar la subida justo después. */
const SIGNED_URL_TTL_SECONDS = 60;

/** Debe coincidir con MAX_UPLOAD_BYTES de src/app/core/services/pinata.service.ts. */
const MAX_UPLOAD_BYTES = 100 * 1000 * 1000;

/**
 * Tipos admitidos por extensión. Debe coincidir con ALLOWED_EXTENSIONS de
 * src/app/core/models/allowed-file-types.ts (el frontend envía el archivo con este MIME).
 */
const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.epub': 'application/epub+zip',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
};

/** Orígenes desde los que el navegador puede llamar a la función (App Check es la barrera real). */
const ALLOWED_ORIGINS = [
  'https://alejandria-web.web.app',
  'https://alejandria-web.firebaseapp.com',
  'https://alejandria.ink',
  'https://www.alejandria.ink',
  /^http:\/\/localhost:\d+$/,
];

interface CreateUploadUrlRequest {
  fileName: string;
  fileSize: number;
}

interface CreateUploadUrlResponse {
  url: string;
  mimeType: string;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? '' : fileName.slice(dot).toLowerCase();
}

function parseRequest(data: unknown): CreateUploadUrlRequest & { mimeType: string } {
  const { fileName, fileSize } = (data ?? {}) as Partial<CreateUploadUrlRequest>;

  if (typeof fileName !== 'string' || fileName.trim() === '' || fileName.length > 255) {
    throw new HttpsError('invalid-argument', 'Nombre de archivo no válido.');
  }
  const mimeType = MIME_BY_EXTENSION[extensionOf(fileName)];
  if (!mimeType) {
    throw new HttpsError('invalid-argument', 'Tipo de archivo no admitido.');
  }
  if (!Number.isInteger(fileSize) || (fileSize as number) <= 0 || (fileSize as number) > MAX_UPLOAD_BYTES) {
    throw new HttpsError('invalid-argument', 'Tamaño de archivo no válido.');
  }

  return { fileName: fileName.trim(), fileSize: fileSize as number, mimeType };
}

/**
 * Devuelve una URL de subida firmada de Pinata: válida durante SIGNED_URL_TTL_SECONDS,
 * limitada en tamaño y tipo. El navegador sube el archivo directamente a esa URL, así que el
 * JWT nunca sale del servidor y el archivo no pasa por la función (sin el límite de ~32 MB).
 */
export const createPinataUploadUrl = onCall<unknown, Promise<CreateUploadUrlResponse>>(
  {
    enforceAppCheck: true,      // rechaza peticiones sin un token de App Check válido
    consumeAppCheckToken: true, // marca el token como usado; los repetidos se rechazan abajo
    secrets: [PINATA_JWT],
    cors: ALLOWED_ORIGINS,
    maxInstances: 5,
    timeoutSeconds: 15,
  },
  async (request) => {
    // firebase-functions no rechaza los tokens ya usados: solo los señala aquí.
    if (request.app?.alreadyConsumed) {
      logger.warn('Token de App Check reutilizado', { appId: request.app.appId });
      throw new HttpsError('unauthenticated', 'Token de App Check ya utilizado.');
    }

    const { fileName, fileSize, mimeType } = parseRequest(request.data);

    const response = await fetch(PINATA_SIGN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PINATA_JWT.value()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        network: 'public',
        date: Math.floor(Date.now() / 1000),
        expires: SIGNED_URL_TTL_SECONDS,
        filename: fileName,
        max_file_size: MAX_UPLOAD_BYTES,
        allow_mime_types: [mimeType],
        keyvalues: { app: 'alejandria' },
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.error('Pinata rechazó la firma', { status: response.status, detail, fileName, fileSize });
      throw new HttpsError('unavailable', 'No se pudo preparar la subida a IPFS. Intenta de nuevo.');
    }

    const json = (await response.json()) as { data?: unknown };
    if (typeof json.data !== 'string' || !json.data.startsWith('https://')) {
      logger.error('Respuesta inesperada de Pinata', { json });
      throw new HttpsError('internal', 'Respuesta inesperada del servicio de IPFS.');
    }

    logger.info('URL de subida firmada', { fileName, fileSize });
    return { url: json.data, mimeType };
  },
);
