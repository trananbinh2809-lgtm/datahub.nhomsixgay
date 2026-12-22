import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { DEFAULT_ALLOWED_EXTENSIONS } from './validation.ts';

// PostgreSQL qua connection pool. DATABASE_URL bắt buộc đặt trong .env
// (xem .env.example), ví dụ: postgres://datahub:matkhau@localhost:5432/datahub
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
if (!DATABASE_URL) {
  throw new Error(
    'Thiếu DATABASE_URL: hãy tạo file .env từ .env.example và điền chuỗi kết nối PostgreSQL.',
  );
}

// COUNT/SUM trả về int8 và AVG trả về numeric: chuyển thành number nhất quán.
pg.types.setTypeParser(20, (value: string) => Number(value));
pg.types.setTypeParser(1700, (value: string) => Number(value));

export const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  console.error('Lỗi kết nối nền PostgreSQL:', err);
});

export type QueryParam = string | number | boolean | null;

export interface RunResult {
  rowCount: number;
  /** id của dòng vừa chèn, khi câu INSERT có RETURNING id. */
  lastInsertRowid: number | undefined;
}

export interface DbTx {
  query: <T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: QueryParam[],
  ) => Promise<pg.QueryResult<T>>;
  queryOne: <T = Record<string, unknown>>(text: string, params?: QueryParam[]) => Promise<T | undefined>;
  queryAll: <T = Record<string, unknown>>(text: string, params?: QueryParam[]) => Promise<T[]>;
  queryRun: (text: string, params?: QueryParam[]) => Promise<RunResult>;
}

function wrapQueryable(target: pg.Pool | pg.PoolClient): DbTx {
  return {
    query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: QueryParam[] = []) {
      return target.query<T>(text, params);
    },
    async queryOne<T = Record<string, unknown>>(text: string, params: QueryParam[] = []) {
      const result = await target.query(text, params);
      return result.rows[0] as T | undefined;
    },
    async queryAll<T = Record<string, unknown>>(text: string, params: QueryParam[] = []) {
      const result = await target.query(text, params);
      return result.rows as T[];
    },
    async queryRun(text: string, params: QueryParam[] = []) {
      const result = await target.query(text, params);
      return {
        rowCount: result.rowCount ?? 0,
        lastInsertRowid: result.rows[0]?.id as number | undefined,
      };
    },
  };
}

const rootDb = wrapQueryable(pool);

export const query = rootDb.query;
export const queryOne = rootDb.queryOne;
export const queryAll = rootDb.queryAll;
export const queryRun = rootDb.queryRun;

export async function withTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(wrapQueryable(client));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Dọn refresh_tokens và mã OTP đã hết hạn để bảng không phình vô hạn. */
export async function cleanupExpiredAuthRecords(): Promise<void> {
  await queryRun(
    "DELETE FROM refresh_tokens WHERE expires_at < now() OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days')",
  ).catch(() => undefined);
  await queryRun(
    "DELETE FROM password_change_codes WHERE expires_at < now() - interval '1 day'",
  ).catch(() => undefined);
}

let cleanupTimer: ReturnType<typeof setInterval> | null = null;
export function startAuthCleanupJob(): void {
  if (cleanupTimer) return;
  void cleanupExpiredAuthRecords();
  cleanupTimer = setInterval(() => {
    void cleanupExpiredAuthRecords();
  }, 6 * 60 * 60 * 1000);
  cleanupTimer.unref();
}

export function stopAuthCleanupJob(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

/** Tạo bảng (server/schema.sql) và cài đặt mặc định. Gọi một lần khi khởi động. */
export async function initDatabase(): Promise<void> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(currentDir, 'schema.sql'),
    path.resolve(process.cwd(), 'server', 'schema.sql'),
  ];
  const schemaPath = candidates.find((p) => fs.existsSync(p));
  if (!schemaPath) {
    throw new Error('Không tìm thấy file server/schema.sql.');
  }
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schema);
  await initDefaultSettings();
}

export async function initDefaultSettings(): Promise<void> {
  await queryRun(
    'INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
    ['max_file_size_mb', '25'],
  );
  await queryRun(
    'INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
    ['allowed_extensions', DEFAULT_ALLOWED_EXTENSIONS.join(',')],
  );
}

export async function getSystemSettings(): Promise<{ maxFileSizeMb: number; allowedExtensions: string[] }> {
  const rows = await queryAll<{ key: string; value: string }>('SELECT key, value FROM system_settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const maxRaw = Number(map.get('max_file_size_mb') || '25');
  const maxFileSizeMb = Number.isFinite(maxRaw) && maxRaw >= 1 && maxRaw <= 200 ? maxRaw : 25;
  const extRaw = map.get('allowed_extensions') || DEFAULT_ALLOWED_EXTENSIONS.join(',');
  const allowedExtensions = extRaw
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  return { maxFileSizeMb, allowedExtensions };
}

export async function logActivity(params: {
  userId: number;
  groupId?: number | null;
  projectId?: number | null;
  taskId?: number | null;
  activityType: string;
  description: string;
  targetType?: string;
  targetId?: number | null;
  targetLabel?: string;
}): Promise<void> {
  await queryRun(
    `INSERT INTO activity_logs (
      user_id, group_id, project_id, task_id,
      activity_type, description, target_type, target_id, target_label
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      params.userId,
      params.groupId ?? null,
      params.projectId ?? null,
      params.taskId ?? null,
      params.activityType,
      params.description,
      params.targetType ?? '',
      params.targetId ?? null,
      params.targetLabel ?? '',
    ],
  );
}
