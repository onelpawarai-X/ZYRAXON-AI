// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { AwsServiceError, AwsTimeoutError } from "@zyraxon-ai/own-sts";
import { AthenaClient, castRow, castValue } from "../src/client";

const credentials = { accessKeyId: "AKIA_ATHENA", secretAccessKey: "athena-secret" };
const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Call {
  target: string | null;
  body: Record<string, unknown>;
}

/** Emulates the Athena JSON 1.1 control plane. */
function startAthena(options: { rowsPerPage?: number; failQuery?: boolean } = {}) {
  const calls: Call[] = [];
  const rowsPerPage = options.rowsPerPage ?? 2;
  const columns = [
    { Name: "id", Type: "integer" },
    { Name: "name", Type: "varchar" },
    { Name: "score", Type: "double" },
    { Name: "active", Type: "boolean" },
    { Name: "created", Type: "timestamp" },
  ];
  const data = [
    ["1", "alpha", "9.5", "true", "2024-01-01 10:00:00.000"],
    ["2", "beta", "7.25", "false", "2024-01-02 11:30:00.000"],
    ["3", "gamma", "0", "true", "2024-01-03 12:45:00.000"],
    ["4", "delta", "1.5", "false", "2024-01-04 13:00:00.000"],
    ["5", "epsilon", "2.5", "true", "2024-01-05 14:00:00.000"],
  ];
  let polls = 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const target = request.headers.get("x-amz-target");
      const body = JSON.parse((await request.text()) || "{}") as Record<string, unknown>;
      calls.push({ target, body });

      const json = (payload: unknown, status = 200) =>
        new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/x-amz-json-1.1" } });

      switch (target) {
        case "AmazonAthena.StartQueryExecution":
          return json({ QueryExecutionId: "q-1" });
        case "AmazonAthena.GetQueryExecution": {
          polls += 1;
          const state = options.failQuery ? "FAILED" : polls >= 2 ? "SUCCEEDED" : "RUNNING";
          return json({
            QueryExecution: {
              QueryExecutionId: body.QueryExecutionId,
              Query: "SELECT * FROM t",
              StatementType: "DML",
              WorkGroup: "primary",
              Status: {
                State: state,
                StateChangeReason: state === "FAILED" ? "COLUMN_NOT_FOUND: line 1:8" : undefined,
                SubmissionDateTime: "2024-01-01T00:00:00.000Z",
                CompletionDateTime: state === "SUCCEEDED" ? "2024-01-01T00:00:01.000Z" : undefined,
              },
              Statistics: { EngineExecutionTimeInMillis: 120, DataScannedInBytes: 4096 },
              ResultConfiguration: { OutputLocation: "s3://results/q-1/" },
            },
          });
        }
        case "AmazonAthena.GetQueryResults": {
          const token = (body.NextToken as string | undefined) ?? "0";
          const start = Number(token);
          const pageRows = data.slice(start, start + rowsPerPage).map((values) => ({
            Data: values.map((value) => ({ VarCharValue: value })),
          }));
          const header = start === 0 ? [{ Data: columns.map((column) => ({ VarCharValue: column.Name })) }] : [];
          const next = start + rowsPerPage < data.length ? String(start + rowsPerPage) : undefined;
          return json({
            ResultSet: { Rows: [...header, ...pageRows], ResultSetMetadata: { ColumnInfo: columns } },
            NextToken: next,
          });
        }
        case "AmazonAthena.StopQueryExecution":
          return json({});
        case "AmazonAthena.ListQueryExecutions":
          return json({ QueryExecutionIds: ["q-1", "q-2"], NextToken: "page-2" });
        case "AmazonAthena.ListWorkGroups":
          return json({ WorkGroups: [{ Name: "primary", State: "ENABLED", CreationTime: "2024-01-01T00:00:00.000Z" }] });
        case "AmazonAthena.ListDatabases":
          return json({ DatabaseList: [{ Name: "analytics", Description: "analytics db", Parameters: { owner: "data" } }] });
        case "AmazonAthena.ListTableMetadata":
          return json({
            TableMetadataList: [{ Name: "events", TableType: "EXTERNAL_TABLE", Columns: [{ Name: "id", Type: "integer" }] }],
          });
        case "AmazonAthena.BatchGetQueryExecution":
          return json({
            QueryExecutions: [{ QueryExecutionId: "q-1", Status: { State: "SUCCEEDED" } }],
            UnprocessedQueryExecutionIds: [{ QueryExecutionId: "q-404" }],
          });
        default:
          return json({ __type: "InvalidRequestException", message: `unknown target ${target}` }, 400);
      }
    },
  });
  servers.push(server);

  return {
    calls,
    client: new AthenaClient({
      region: "us-east-1",
      endpoint: `http://127.0.0.1:${server.port}`,
      credentials,
      workGroup: "primary",
      outputLocation: "s3://results/",
      database: "analytics",
    }),
  };
}

describe("query execution", () => {
  test("startQueryExecution sends the documented target and defaults", async () => {
    const { calls, client } = startAthena();
    const result = await client.startQueryExecution({ queryString: "SELECT 1" });
    expect(result.queryExecutionId).toBe("q-1");
    expect(calls[0]!.target).toBe("AmazonAthena.StartQueryExecution");
    expect(calls[0]!.body).toMatchObject({
      QueryString: "SELECT 1",
      QueryExecutionContext: { Database: "analytics" },
      ResultConfiguration: { OutputLocation: "s3://results/" },
      WorkGroup: "primary",
    });
  });

  test("startQueryExecution rejects empty SQL", async () => {
    const { client } = startAthena();
    await expect(client.startQueryExecution({ queryString: "   " })).rejects.toThrow(/queryString is required/);
  });

  test("waitForQuery polls until success and reports progress", async () => {
    const { client } = startAthena();
    const states: string[] = [];
    const execution = await client.waitForQuery("q-1", { pollIntervalMs: 1, onPoll: (e) => states.push(e.status.state) });
    expect(states).toEqual(["RUNNING", "SUCCEEDED"]);
    expect(execution.statistics?.dataScannedInBytes).toBe(4096);
    expect(execution.status.submissionDateTime).toBeInstanceOf(Date);
    expect(execution.resultConfiguration?.outputLocation).toBe("s3://results/q-1/");
  });

  test("waitForQuery surfaces engine failures with the reason", async () => {
    const { client } = startAthena({ failQuery: true });
    const error = (await client.waitForQuery("q-1", { pollIntervalMs: 1 }).catch((e) => e)) as AwsServiceError;
    expect(error).toBeInstanceOf(AwsServiceError);
    expect(error.code).toBe("QueryFailed");
    expect(error.message).toContain("COLUMN_NOT_FOUND");
  });

  test("waitForQuery times out on a stuck query", async () => {
    const { client } = startAthena();
    // The first poll always returns RUNNING; a 1ms budget expires immediately.
    const error = (await client.waitForQuery("q-1", { timeoutMs: 0, pollIntervalMs: 1 }).catch((e) => e)) as AwsTimeoutError;
    expect(error).toBeInstanceOf(AwsTimeoutError);
    expect(error.message).toContain("did not finish");
  });

  test("waitForQuery honours an abort signal", async () => {
    const { client } = startAthena();
    const controller = new AbortController();
    controller.abort(new Error("stop polling"));
    await expect(client.waitForQuery("q-1", { signal: controller.signal })).rejects.toThrow("stop polling");
  });

  test("runQuery pages results, skips the header and casts every column", async () => {
    const { client } = startAthena();
    const result = await client.runQuery({ queryString: "SELECT * FROM t", pollIntervalMs: 1 });
    expect(result.queryExecutionId).toBe("q-1");
    expect(result.columns.map((column) => column.name)).toEqual(["id", "name", "score", "active", "created"]);
    expect(result.rows).toHaveLength(5);
    expect(result.rows[0]).toMatchObject({ id: 1, name: "alpha", score: 9.5, active: true });
    expect(result.rows[0]!.created).toBeInstanceOf(Date);
    expect(result.outputLocation).toBe("s3://results/q-1/");
  });

  test("query returns typed rows", async () => {
    const { client } = startAthena();
    interface Row {
      id: number;
      name: string;
    }
    const rows = await client.query<Row>("SELECT * FROM t", { pollIntervalMs: 1 });
    expect(rows.map((row) => row.name)).toEqual(["alpha", "beta", "gamma", "delta", "epsilon"]);
  });

  test("paginateQueryResults keeps the header when requested", async () => {
    const { client } = startAthena();
    const pages: number[] = [];
    for await (const page of client.paginateQueryResults("q-1", { maxResults: 2 })) pages.push(page.resultSet.rows.length);
    expect(pages).toEqual([3, 2, 1]);
  });

  test("stopQueryExecution and control-plane calls use the right targets", async () => {
    const { calls, client } = startAthena();
    await client.stopQueryExecution("q-1");
    expect(calls[0]!.target).toBe("AmazonAthena.StopQueryExecution");
    expect(calls[0]!.body).toEqual({ QueryExecutionId: "q-1" });

    expect(await client.listQueryExecutions()).toEqual({ queryExecutionIds: ["q-1", "q-2"], nextToken: "page-2" });
    const groups = await client.listWorkGroups();
    expect(groups.workGroups[0]).toMatchObject({ name: "primary", state: "ENABLED" });
    expect(groups.workGroups[0]!.creationTime).toBeInstanceOf(Date);
    expect((await client.listDatabases()).databases[0]).toMatchObject({ name: "analytics", parameters: { owner: "data" } });
    expect((await client.listTableMetadata({ database: "analytics" })).tables[0]).toEqual({
      name: "events",
      tableType: "EXTERNAL_TABLE",
      columns: [{ name: "id", type: "integer" }],
    });
  });

  test("batchGetQueryExecution reports unprocessed ids", async () => {
    const { client } = startAthena();
    const result = await client.batchGetQueryExecution(["q-1", "q-404"]);
    expect(result.queryExecutions[0]!.status.state).toBe("SUCCEEDED");
    expect(result.unprocessed).toEqual(["q-404"]);
    expect(await client.batchGetQueryExecution([])).toEqual({ queryExecutions: [], unprocessed: [] });
    await expect(client.batchGetQueryExecution(Array.from({ length: 51 }, (_, i) => `q${i}`))).rejects.toThrow(/at most 50/);
  });

  test("validates identifiers and page sizes", async () => {
    const { client } = startAthena();
    await expect(client.getQueryExecution("")).rejects.toThrow(/queryExecutionId is required/);
    await expect(client.getQueryResults("q-1", { maxResults: 0 })).rejects.toThrow(/maxResults/);
    await expect(client.listTableMetadata({ database: "" })).rejects.toThrow(/database is required/);
  });
});

describe("row casting", () => {
  test("castValue handles numeric, boolean, temporal and string types", () => {
    expect(castValue("42", "integer")).toBe(42);
    expect(castValue("42", "bigint")).toBe(42);
    expect(castValue("1.5", "double")).toBe(1.5);
    expect(castValue("not-a-number", "integer")).toBe("not-a-number");
    expect(castValue("true", "boolean")).toBe(true);
    expect(castValue("false", "boolean")).toBe(false);
    expect(castValue("maybe", "boolean")).toBe("maybe");
    expect(castValue("2024-05-01 10:00:00.000", "timestamp")).toBeInstanceOf(Date);
    expect(castValue("2024-05-01T10:00:00.000Z", "timestamp")).toBeInstanceOf(Date);
    expect(castValue("2024-13-99", "date")).toBe("2024-13-99");
    expect(castValue("1.23", "decimal(10,2)")).toBe("1.23");
    expect(castValue("text", "varchar")).toBe("text");
  });

  test("castRow maps by label and preserves nulls", () => {
    const row = castRow(
      [
        { name: "id", type: "integer" },
        { name: "amount", label: "total", type: "double" },
        { name: "missing", type: "varchar" },
      ],
      { data: [{ varCharValue: "7" }, { varCharValue: "3.5" }] },
    );
    expect(row).toEqual({ id: 7, total: 3.5, missing: null });
  });

  test("parseOutputLocation extracts bucket and prefix", () => {
    expect(AthenaClient.parseOutputLocation("s3://bucket/path/to/results/")).toEqual({ bucket: "bucket", prefix: "path/to/results/" });
    expect(AthenaClient.parseOutputLocation(undefined)).toBeUndefined();
    expect(AthenaClient.parseOutputLocation("https://example.com")).toBeUndefined();
  });
});
