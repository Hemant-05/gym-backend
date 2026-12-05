import mysql, { type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { env } from '../env.js';

export type QueryResult<T = any> = { rows: T[]; rowCount: number };

type Executor = Pick<PoolConnection, 'query'> | ReturnType<typeof mysql.createPool>;

function convertPlaceholders(sql: string, values: unknown[]): { sql: string; values: unknown[] } {
  const orderedValues: unknown[] = [];
  return {
    sql: sql.replace(/\$(\d+)/g, (_match, position) => {
      const value = values[Number(position) - 1];
      orderedValues.push(Array.isArray(value) ? JSON.stringify(value) : value);
      return '?';
    }).replace(/ ILIKE /g, ' LIKE '),
    values: orderedValues
  };
}

export class DatabaseClient {
  constructor(private readonly executor: Executor) {}

  async query<T = any>(sourceSql: string, values: unknown[] = []): Promise<QueryResult<T>> {
    const returning = sourceSql.match(/\s+RETURNING\s+(.+)\s*;?$/is);
    const sqlWithoutReturning = returning ? sourceSql.slice(0, returning.index).trim() : sourceSql;
    const { sql, values: convertedValues } = convertPlaceholders(sqlWithoutReturning, values);
    const [result] = await this.executor.query(sql, convertedValues);
    if (Array.isArray(result)) return { rows: result as T[], rowCount: result.length };
    if (!returning) return { rows: [], rowCount: (result as ResultSetHeader).affectedRows ?? 0 };

    const table = sqlWithoutReturning.match(/^\s*(?:INSERT\s+INTO|UPDATE)\s+`?([a-z_]+)`?/i)?.[1];
    if (!table) throw new Error('MySQL RETURNING emulation could not find a table name.');
    const header = result as ResultSetHeader;
    const idPlaceholder = sourceSql.match(/\bWHERE\s+id\s*=\s*\$(\d+)/i);
    const id = idPlaceholder ? values[Number(idPlaceholder[1]) - 1] : header.insertId;
    if (!id) return { rows: [], rowCount: 0 };
    const columns = returning[1].trim().replace(/;$/, '');
    const [rows] = await this.executor.query(`SELECT ${columns} FROM \`${table}\` WHERE id = ?`, [id]);
    return { rows: rows as T[], rowCount: (rows as T[]).length };
  }

  async beginTransaction(): Promise<void> { await (this.executor as PoolConnection).beginTransaction(); }
  async commit(): Promise<void> { await (this.executor as PoolConnection).commit(); }
  async rollback(): Promise<void> { await (this.executor as PoolConnection).rollback(); }
  release(): void { if ('release' in this.executor) (this.executor as PoolConnection).release(); }
}

const mysqlPool = mysql.createPool({
  uri: env.DATABASE_URL,
  waitForConnections: true,
  connectionLimit: 10,
  enableKeepAlive: true,
  jsonStrings: false
});

export const pool = new DatabaseClient(mysqlPool);
export async function getClient(): Promise<DatabaseClient> { return new DatabaseClient(await mysqlPool.getConnection()); }
export async function closePool(): Promise<void> { await mysqlPool.end(); }
