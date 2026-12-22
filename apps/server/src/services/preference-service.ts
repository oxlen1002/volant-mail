import type { Preferences, UpdatePreferencesBody } from '@volant/shared/contracts';
import type { PreferenceRepository } from '../database/repositories/preference-repository.ts';

export class PreferenceService {
  readonly #repository: PreferenceRepository;
  #preferences: Preferences;

  constructor(repository: PreferenceRepository) {
    this.#repository = repository;
    this.#preferences = repository.load();
  }

  get current(): Preferences {
    return this.#preferences;
  }

  update(changes: UpdatePreferencesBody): Preferences {
    this.#repository.save(changes);
    this.#preferences = this.#repository.load();
    return this.#preferences;
  }
}
