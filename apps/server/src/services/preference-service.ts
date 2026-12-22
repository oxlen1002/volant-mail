import type { Preferences, UpdatePreferencesBody } from '@volant/shared/contracts';
import type { PreferenceRepository } from '../database/repositories/preference-repository.ts';

type PreferenceListener = (preferences: Preferences) => void;

export class PreferenceService {
  readonly #repository: PreferenceRepository;
  readonly #listeners = new Set<PreferenceListener>();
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
    for (const listener of this.#listeners) {
      listener(this.#preferences);
    }
    return this.#preferences;
  }

  /** 需要立即生效的设置（例如开机启动）由使用它的模块订阅；返回取消订阅的函数 */
  subscribe(listener: PreferenceListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
