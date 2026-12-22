import type { ContactDto } from '@volant/shared/contracts';
import type { ContactRepository } from '../database/repositories/contact-repository.ts';

const MAX_SUGGESTIONS = 8;

export class ContactService {
  readonly #contacts: ContactRepository;

  constructor(contacts: ContactRepository) {
    this.#contacts = contacts;
  }

  suggest(keyword: string): ContactDto[] {
    return this.#contacts.suggest(keyword.trim(), MAX_SUGGESTIONS);
  }

  /** 信任后，该发件人的邮件会直接加载远程图片 */
  trustSender(address: string): void {
    this.#contacts.trustSender(address.trim());
  }
}
