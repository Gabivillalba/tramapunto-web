// lib/r2-presign.js
// Firma una URL temporal (presigned PUT) para subir un objeto a Cloudflare R2
// usando el protocolo S3 / AWS Signature V4. Sin dependencias: solo 'crypto' de Node.
//
// Por qué presigned URL y no subir el archivo a través de la función:
//   - El Secret de R2 nunca sale del servidor (igual que el principio "privilegio solo en serverless").
//   - El navegador sube el video DIRECTO a R2, esquivando el límite de 4,5 MB de body de Vercel.
//
// Variables de entorno esperadas (se configuran en Vercel):
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_BASE
import crypto from 'node:crypto';

const enc = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
// Igual que enc() pero sin escapar '/', para el path del objeto.
const encPath = (p) => p.split('/').map(enc).join('/');

const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/**
 * Devuelve una URL presigned para hacer PUT de un objeto en R2.
 * @param {object} o
 * @param {string} o.accountId  R2_ACCOUNT_ID
 * @param {string} o.accessKeyId
 * @param {string} o.secretAccessKey
 * @param {string} o.bucket
 * @param {string} o.key        ruta del objeto dentro del bucket (sin '/' inicial)
 * @param {number} [o.expiresIn=900]  segundos de validez (máx 7 días)
 * @returns {string} URL lista para PUT del archivo crudo como body
 */
export function presignPutUrl({ accountId, accessKeyId, secretAccessKey, bucket, key, expiresIn = 900 }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${bucket}/${encPath(key)}`;

  // Query canónica (ordenada alfabéticamente), firmando solo el header 'host'.
  const q = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(q)
    .sort()
    .map((k) => `${enc(k)}=${enc(q[k])}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = 'host';
  const payloadHash = 'UNSIGNED-PAYLOAD';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac('AWS4' + secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Devuelve una URL presigned para hacer GET en R2 (leer un objeto, o listar el
 * bucket si key='' y se pasan params de listado en `query`). Mismo SigV4 que el PUT.
 * @param {object} o
 * @param {string} o.key     ruta del objeto; '' para operar a nivel bucket (list)
 * @param {object} [o.query] params extra de query (ej: {'list-type':'2','prefix':'waitlist/'})
 * @returns {string} URL lista para GET
 */
export function presignGetUrl({ accountId, accessKeyId, secretAccessKey, bucket, key = '', query = {}, expiresIn = 300 }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = key ? `/${bucket}/${encPath(key)}` : `/${bucket}`;

  const allQ = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(allQ)
    .sort()
    .map((k) => `${enc(k)}=${enc(allQ[k])}`)
    .join('&');

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac('AWS4' + secretAccessKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/**
 * Arma una key única para un archivo de creador (video o imagen) y valida el content-type.
 * @param {string} o.family  'video' o 'image': qué familia de content-type se acepta.
 * @returns {{ key: string, publicUrl: string } | null}  null si el tipo no coincide con la familia.
 */
export function buildMediaTarget({ scope = 'videos', ownerId = 'anon', contentType = '', publicBase = '', family = 'video' }) {
  const ct = String(contentType).toLowerCase();
  if (family === 'video' && !/^video\//.test(ct)) return null;
  if (family === 'image' && !/^image\//.test(ct)) return null;
  if (family === 'pdf' && ct !== 'application/pdf') return null;
  if (family === 'pieza' && !/^(image|video)\//.test(ct) && ct !== 'application/pdf') return null;
  const extMap = {
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif',
    'application/pdf': 'pdf',
  };
  const ext = extMap[ct] || (family === 'image' || /^image\//.test(ct) ? 'jpg' : family === 'pdf' ? 'pdf' : 'mp4');
  const rand = (globalThis.crypto?.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/-/g, '');
  const safeOwner = String(ownerId).replace(/[^a-zA-Z0-9._-]/g, '') || 'anon';
  const key = `${scope}/${safeOwner}/${Date.now()}_${rand}.${ext}`;
  const publicUrl = `${publicBase.replace(/\/$/, '')}/${key}`;
  return { key, publicUrl, contentType: ct };
}
