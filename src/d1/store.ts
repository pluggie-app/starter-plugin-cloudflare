import { z } from "zod";
import { reviewSchema, type ListQuery, type Review } from "../plugin/model.js";
import type { ReviewStore } from "../plugin/store.js";

/** The part of a D1 binding the store uses; the real binding and a test fake both fit. */
export interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all(): Promise<{ results: unknown[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface D1Like {
  prepare(sql: string): D1Statement;
}

const COLUMNS = `id, subject, rating, body, author, status, created_at AS createdAt, approved_at AS approvedAt`;

const rows = async (stmt: D1Statement): Promise<Review[]> =>
  z.array(reviewSchema).parse((await stmt.all()).results);

/** Reviews in D1; every statement is scoped by `environment_id`. */
export function createD1ReviewStore(db: D1Like): ReviewStore {
  return {
    async insert(environmentId, r) {
      await db
        .prepare(
          `INSERT INTO reviews (environment_id, id, subject, rating, body, author, status, created_at, approved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          environmentId,
          r.id,
          r.subject,
          r.rating,
          r.body,
          r.author,
          r.status,
          r.createdAt,
          r.approvedAt,
        )
        .run();
    },

    async approve(environmentId, id, at) {
      const [row] = await rows(
        db
          .prepare(
            `UPDATE reviews SET status = 'approved', approved_at = coalesce(approved_at, ?)
              WHERE environment_id = ? AND id = ? RETURNING ${COLUMNS}`,
          )
          .bind(at, environmentId, id),
      );
      return row;
    },

    list(environmentId, query: ListQuery) {
      return rows(
        db
          .prepare(
            `SELECT ${COLUMNS} FROM reviews
              WHERE environment_id = ? AND (? IS NULL OR status = ?) AND (? IS NULL OR subject = ?)
              ORDER BY created_at DESC, id LIMIT ?`,
          )
          .bind(
            environmentId,
            query.status ?? null,
            query.status ?? null,
            query.subject ?? null,
            query.subject ?? null,
            query.limit,
          ),
      );
    },

    async recordEvent(environmentId, event) {
      const res = await db
        .prepare(
          `INSERT OR IGNORE INTO processed_events (environment_id, event_id, type) VALUES (?, ?, ?)`,
        )
        .bind(environmentId, event.id, event.type)
        .run();
      return res.meta.changes > 0;
    },

    async ping() {
      await db.prepare("SELECT 1").all();
    },
  };
}
