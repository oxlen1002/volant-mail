import { Type, type Static } from 'typebox';
import { LIMITS } from '../limits.ts';

export const MailAddressSchema = Type.Object({
  name: Type.String({ maxLength: 200 }),
  address: Type.String({ maxLength: LIMITS.emailLength }),
});
export type MailAddress = Static<typeof MailAddressSchema>;

export const NumericIdParamsSchema = Type.Object({ id: Type.Integer({ minimum: 1 }) });
export const TextIdParamsSchema = Type.Object({ id: Type.String({ minLength: 1, maxLength: 64 }) });
