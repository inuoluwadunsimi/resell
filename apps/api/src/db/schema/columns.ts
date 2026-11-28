import { customType, timestamp } from 'drizzle-orm/pg-core';

/** Case-insensitive text (requires the citext extension, enabled in 0000_init). */
export const citext = customType<{ data: string }>({ dataType: () => 'citext' });

export const timestamptz = () => timestamp({ withTimezone: true, mode: 'date' });
