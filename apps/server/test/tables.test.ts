import { getTableColumns } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { Client } from "pg";
import { expect, test } from "vitest";
import * as tables from "../src/db/tables.ts";
import { newDatabase } from "./database.ts";

type Column = {
  type: string;
  required: boolean;
  filledIn: boolean;
  primary: boolean;
  values: string[] | null;
};

test("Drizzle knows every table and column as the migrations made them", async () => {
  const { adminUrl } = await newDatabase();
  const db = new Client({ connectionString: adminUrl });
  await db.connect();
  const { rows } = await db
    .query<Column & { name: string }>(`
      select n.nspname || '.' || c.relname || '.' || a.attname as name,
        format_type(a.atttypid, a.atttypmod) as type,
        a.attnotnull as required,
        a.atthasdef as "filledIn",
        exists (select from pg_constraint k where k.conrelid = c.oid and k.contype = 'p' and k.conkey = array[a.attnum]) as primary,
        (select array(select m[1] from regexp_matches(pg_get_constraintdef(k.oid), '''([^'']+)''::text', 'g') m)
          from pg_constraint k where k.conrelid = c.oid and k.contype = 'c' and k.conkey = array[a.attnum]
            and pg_get_constraintdef(k.oid) like '%= ANY (ARRAY[%') as values
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('app', 'auth') and c.relkind = 'r'
    `)
    .finally(() => db.end());
  const real = Object.fromEntries(rows.map(({ name, ...column }) => [name, column]));

  const known: Record<string, Column> = {};
  for (const table of Object.values(tables)) {
    if (!(table instanceof PgTable)) continue;
    const { schema, name, columns } = getTableConfig(table);
    for (const [property, column] of Object.entries(getTableColumns(table)))
      expect(property.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)).toBe(column.name);
    for (const column of columns) {
      known[`${schema}.${name}.${column.name}`] = {
        type: column.getSQLType().replace(/^time$/, "time without time zone"),
        required: column.notNull,
        filledIn: column.hasDefault,
        primary: column.primary,
        values: column.enumValues?.length ? [...column.enumValues] : null,
      };
    }
  }
  expect(Object.keys(real).length).toBeGreaterThan(200);
  expect(known).toEqual(real);
});
