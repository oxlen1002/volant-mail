import { DEFAULT_PREFERENCES, PreferencesSchema, type Preferences } from '@volant/shared/contracts';
import { Value } from 'typebox/value';
import type { Database } from '../database.ts';

const PREFERENCE_KEYS = Object.keys(PreferencesSchema.properties) as Array<keyof Preferences>;

export class PreferenceRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /** 逐项校验已保存的值，旧版本遗留的非法值自动回退到默认，不影响启动 */
  load(): Preferences {
    const preferences: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
    const rows = this.#database.all<{ key: string; value_json: string }>('SELECT key, value_json FROM preferences');
    for (const row of rows) {
      const propertySchema = PreferencesSchema.properties[row.key as keyof Preferences];
      const value: unknown = JSON.parse(row.value_json);
      if (propertySchema && Value.Check(propertySchema, value)) {
        preferences[row.key] = value;
      }
    }
    return preferences as Preferences;
  }

  save(changes: Partial<Preferences>): void {
    this.#database.transaction(() => {
      for (const key of PREFERENCE_KEYS.filter((candidate) => changes[candidate] !== undefined)) {
        this.#database.run(
          `INSERT INTO preferences (key, value_json) VALUES (:key, :valueJson)
           ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json`,
          { key, valueJson: JSON.stringify(changes[key]) },
        );
      }
    });
  }
}
