const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface EncryptedEnvelope {
  v: 1;
  iv: string;         // base64 12-byte IV
  ciphertext: string; // base64 AES-256-GCM output
  aad: string;        // authenticated entity id + timestamp
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function deriveMasterKey(
  passphrase: string,
  saltBytes: Uint8Array,
  iterations = 600_000,
): Promise<CryptoKey> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(saltBytes),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptPayload<T>(
  key: CryptoKey,
  payload: T,
  aad: string,
): Promise<EncryptedEnvelope> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(payload));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(aad),
    },
    key,
    plaintext,
  );

  return {
    v: 1,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
    aad,
  };
}

export async function decryptPayload<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: encoder.encode(envelope.aad),
    },
    key,
    ciphertext,
  );
  return JSON.parse(decoder.decode(decrypted)) as T;
}
