import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const CIPHER_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
export const MASTER_KEY_LENGTH = 32;

export interface SealedSecret {
  iv: Uint8Array;
  authTag: Uint8Array;
  ciphertext: Uint8Array;
}

/**
 * 授权码、令牌与 AI 密钥的加密保险箱。
 * 归属者的编号作为附加认证数据参与校验，密文被挪到另一个账户或服务名下时会直接解密失败。
 */
export class CredentialVault {
  readonly #masterKey: Buffer;

  constructor(masterKey: Buffer) {
    if (masterKey.length !== MASTER_KEY_LENGTH) {
      throw new Error(`主密钥长度必须为 ${MASTER_KEY_LENGTH} 字节`);
    }
    this.#masterKey = masterKey;
  }

  seal(ownerId: string, credential: unknown): SealedSecret {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(CIPHER_ALGORITHM, this.#masterKey, iv).setAAD(Buffer.from(ownerId));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credential), 'utf8'), cipher.final()]);
    return { iv, authTag: cipher.getAuthTag(), ciphertext };
  }

  /** 返回 null 表示解不开。常见于把数据目录拷贝到另一台电脑：主密钥留在原机器的钥匙串里 */
  open<TCredential>(ownerId: string, sealed: SealedSecret): TCredential | null {
    try {
      const decipher = createDecipheriv(CIPHER_ALGORITHM, this.#masterKey, sealed.iv)
        .setAAD(Buffer.from(ownerId))
        .setAuthTag(sealed.authTag);
      const plaintext = Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
      return JSON.parse(plaintext.toString('utf8')) as TCredential;
    } catch {
      return null;
    }
  }
}
