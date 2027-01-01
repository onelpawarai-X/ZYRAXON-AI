// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { Client, PlanetScaleError, PlanetScaleValidationError, castValue } from "../src/client";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

const b64 = (value: string) => Buffer.from(value).toString("base64");

interface Call {
  method: string;
  body: Record<string, unknown>;
  authorization: string | null;
}

function startPlanetScale(options: { failFirst?: number } = {}) {
  const calls: Call[] = [];
  let failures = options.failFirst ?? 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const method = url.pathname.split("/").pop()!;
      const body = JSON.parse((await request.text()) || "{}") as Record<string, unknown>;
      calls.push({ method, body, authorization: request.headers.get("authorization") });
      if (failures > 0) {
        failures -= 1;
        return new Response(JSON.stringify({ error: { code: "UNAVAILABLE", message: "try later" } }), { status: 503 });
      }

      const json = (payload: unknown) => new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" } });

      switch (method) {
        case "BeginTransaction":
          return json({ session: { id: "tx-1", branch: "main", signature: "sig-tx", type: "transaction" } });
        case "CommitTransaction":
          return json({});
        case "RollbackTransaction":
          return json({});
        case "Execute": {
          const query = String(body.query);
          if (query.includes("select users")) {
            return json({
              session: { signature: "sig", type: "execute" },
              result: {
                fields: [
                  { name: "id", type: "INT32" },
                  { name: "big", type: "INT64" },
                  { name: "score", type: "FLOAT64" },
                  { name: "name", type: "VARCHAR" },
                  { name: "profile", type: "JSON" },
                  { name: "created_at", type: "DATETIME" },
                  { name: "deleted_at", type: "DATETIME" },
                ],
                rows: [
                  { length: 7, values: [b64("1"), b64("9007199254740993"), b64("9.5"), b64("ada"), b64('{"lang":"ts"}'), b64("2024-01-01 10:00:00"), ""] },
                ],
                rows_affected: 0,
              },
            });
          }
          return json({
            session: { signature: "sig", type: "execute" },
            result: { fields: [], rows: [], insert_id: "42", rows_affected: 1 },
          });
        }
        default:
          return new Response("not found", { status: 404 });
      }
    },
  });
  servers.push(server);

  return {
    calls,
    client: new Client({
      username: "user",
      password: "pass",
      url: `http://127.0.0.1:${server.port}`,
      retry: { attempts: 3, baseDelayMs: 1 },
    }),
  };
}

describe("queries", () => {
  test("sends Basic auth and decodes typed rows", async () => {
    const { client, calls } = startPlanetScale();
    const result = await client.execute<{ id: number; big: bigint; score: number; name: string; profile: unknown; deleted_at: null }>(
      "select users",
      [1, "ada"],
    );

    expect(calls[0]!.method).toBe("Execute");
    expect(calls[0]!.authorization).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`);
    expect(calls[0]!.body.args).toEqual([1, "ada"]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ id: 1, score: 9.5, name: "ada", profile: { lang: "ts" }, deleted_at: null });
    expect(result.rows[0]!.big).toBe(9007199254740993n);
    expect(result.fields.map((field) => field.name)).toContain("created_at");
    expect(result.timeMs).toBeGreaterThanOrEqual(0);
  });

  test("reports insert ids and affected rows", async () => {
    const { client } = startPlanetScale();
    const result = await client.execute("insert into users (name) values (?)", ["ada"]);
    expect(result.insertId).toBe("42");
    expect(result.rowsAffected).toBe(1);
    expect(result.rows).toEqual([]);
  });

  test("retries transient failures", async () => {
    const { client, calls } = startPlanetScale({ failFirst: 1 });
    const result = await client.execute("insert into users (name) values (?)", ["ada"]);
    expect(result.rowsAffected).toBe(1);
    expect(calls).toHaveLength(2);
  });

  test("maps error envelopes", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () => new Response(JSON.stringify({ error: { code: "INVALID_ARGUMENT", message: "syntax error near FROM" } }), { status: 400 }),
    });
    servers.push(server);
    const client = new Client({ username: "u", password: "p", url: `http://127.0.0.1:${server.port}` });
    const error = (await client.execute("select from").catch((e) => e)) as PlanetScaleError;
    expect(error).toBeInstanceOf(PlanetScaleError);
    expect(error.code).toBe("INVALID_ARGUMENT");
    expect(error.status).toBe(400);
    expect(error.message).toContain("syntax error");
  });

  test("read-only clients reject writes before sending", async () => {
    const { client, calls } = startPlanetScale();
    const readOnly = new Client({ username: "u", password: "p", url: client.url, readOnly: true });
    await expect(readOnly.execute("delete from users")).rejects.toThrow(PlanetScaleValidationError);
    expect(calls).toHaveLength(0);
    expect((await readOnly.execute("select users")).rows).toHaveLength(1);
  });
});

describe("transactions", () => {
  test("commits on success and threads the session", async () => {
    const { client, calls } = startPlanetScale();
    const value = await client.transaction(async (tx) => {
      const inserted = await tx.execute("insert into users (name) values (?)", ["ada"]);
      return inserted.rowsAffected;
    });

    expect(value).toBe(1);
    expect(calls.map((call) => call.method)).toEqual(["BeginTransaction", "Execute", "CommitTransaction"]);
    const execute = calls[1]!.body as { session: { signature: string; type: string } };
    expect(execute.session).toMatchObject({ signature: "sig-tx", type: "transaction" });
  });

  test("rolls back when the callback throws and rejects reuse", async () => {
    const { client, calls } = startPlanetScale();
    const txRef: { current?: import("../src/client").Transaction } = {};
    await expect(
      client.transaction(async (tx) => {
        txRef.current = tx;
        throw new Error("business rule violated");
      }),
    ).rejects.toThrow("business rule violated");

    expect(calls.map((call) => call.method)).toEqual(["BeginTransaction", "RollbackTransaction"]);
    await expect(txRef.current!.execute("select 1")).rejects.toThrow(/already closed/);
  });
});

describe("validation and casting", () => {
  test("requires credentials", () => {
    expect(() => new Client({ username: "", password: "p" })).toThrow(/username/);
    expect(() => new Client({ username: "u", password: "" })).toThrow(/password/);
  });

  test("casts MySQL types", () => {
    expect(castValue("42", { type: "INT32" })).toBe(42);
    expect(castValue("42", { type: "UINT64" })).toBe(42);
    expect(castValue("18446744073709551615", { type: "UINT64" })).toBe(18446744073709551615n);
    expect(castValue("1.5", { type: "FLOAT64" })).toBe(1.5);
    expect(castValue('{"a":1}', { type: "JSON" })).toEqual({ a: 1 });
    expect(castValue("not-json", { type: "JSON" })).toBe("not-json");
    expect(castValue("2024-01-01", { type: "DATE" })).toBe("2024-01-01");
    expect(castValue(null, { type: "VARCHAR" })).toBeNull();
    expect(castValue("3", { type: "BIT" })).toBe(3);
  });
});
