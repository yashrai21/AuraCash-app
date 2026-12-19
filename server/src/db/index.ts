import pg from 'pg';

// BIGINT (paise) values comfortably fit in a JS number (< 2^53).
pg.types.setTypeParser(20, (v) => Number(v));
// NUMERIC → number (used by aggregates such as SUM on BIGINT)
pg.types.setTypeParser(1700, (v) => Number(v));
// DATE → keep as 'YYYY-MM-DD' string, no timezone shifting
pg.types.setTypeParser(1082, (v) => v);

export type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export class Database {
  readonly pool: pg.Pool;

  constructor(connectionString: string, ssl = false) {
    this.pool = new pg.Pool({
      connectionString,
      ssl: ssl ? { rejectUnauthorized: true } : undefined,
      max: 10,
    });
  }

  async query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], client?: Queryable) {
    const res = await (client ?? this.pool).query<T>(text, params as any[]);
    return res.rows;
  }

  async one<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], client?: Queryable) {
    const rows = await this.query<T>(text, params, client);
    return rows[0] as T | undefined;
  }

  /** Runs `fn` inside a transaction. Rolls back on any thrown error. */
  async tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  close() {
    return this.pool.end();
  }
}
