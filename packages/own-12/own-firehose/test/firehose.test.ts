// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { AwsServiceError } from "@zyraxon-ai/own-sts";
import { FirehoseClient, RecordBatcher } from "../src/client";

const credentials = { accessKeyId: "AKIA_FIREHOSE", secretAccessKey: "firehose-secret" };
const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Call {
  target: string | null;
  body: Record<string, unknown>;
}

/** Emulates the Firehose JSON control plane, including partial failures. */
function startFirehose(options: { failRecords?: (attempt: number, records: string[]) => string[]; pageSize?: number } = {}) {
  const calls: Call[] = [];
  const batches: string[][] = [];
  const pageSize = options.pageSize ?? 2;
  let putAttempts = 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const target = request.headers.get("x-amz-target");
      const body = JSON.parse((await request.text()) || "{}") as Record<string, unknown>;
      calls.push({ target, body });
      const json = (payload: unknown, status = 200) =>
        new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/x-amz-json-1.1" } });

      switch (target) {
        case "Firehose_20150804.PutRecord":
          return json({ RecordId: "rec-1", Encrypted: false });
        case "Firehose_20150804.PutRecordBatch": {
          putAttempts += 1;
          const records = (body.Records as Array<{ Data: string }>).map((record) => Buffer.from(record.Data, "base64").toString());
          batches.push(records);
          const failing = new Set(options.failRecords?.(putAttempts, records) ?? []);
          const requestResponses = records.map((record, index) =>
            failing.has(record)
              ? { ErrorCode: "ServiceUnavailableException", ErrorMessage: "try again" }
              : { RecordId: `rec-${index}` },
          );
          const failedPutCount = requestResponses.filter((entry) => "ErrorCode" in entry).length;
          return json({ FailedPutCount: failedPutCount, Encrypted: false, RequestResponses: requestResponses });
        }
        case "Firehose_20150804.CreateDeliveryStream":
          return json({ DeliveryStreamARN: "arn:aws:firehose:us-east-1:1:deliverystream/events" });
        case "Firehose_20150804.DescribeDeliveryStream":
          return json({
            DeliveryStreamDescription: {
              DeliveryStreamName: "events",
              DeliveryStreamARN: "arn:aws:firehose:us-east-1:1:deliverystream/events",
              DeliveryStreamStatus: "ACTIVE",
              DeliveryStreamType: "DirectPut",
              VersionId: "3",
              CreateTimestamp: "2024-01-01T00:00:00.000Z",
              HasMoreDestinations: false,
              Destinations: [
                {
                  DestinationId: "destinationId-000000000001",
                  ExtendedS3DestinationDescription: {
                    BucketARN: "arn:aws:s3:::logs",
                    Prefix: "raw/",
                    RoleARN: "arn:aws:iam::1:role/firehose",
                  },
                },
              ],
            },
          });
        case "Firehose_20150804.ListDeliveryStreams": {
          const start = body.ExclusiveStartDeliveryStreamName as string | undefined;
          const all = ["events", "metrics", "audit", "traces"];
          const remaining = start === undefined ? all : all.slice(all.indexOf(start) + 1);
          const page = remaining.slice(0, pageSize);
          return json({ DeliveryStreamNames: page, HasMoreDeliveryStreams: remaining.length > pageSize });
        }
        case "Firehose_20150804.ListTagsForDeliveryStream":
          return json({ Tags: [{ Key: "team", Value: "data" }] });
        default:
          return json({});
      }
    },
  });
  servers.push(server);

  return {
    calls,
    batches,
    client: new FirehoseClient({
      region: "us-east-1",
      endpoint: `http://127.0.0.1:${server.port}`,
      credentials,
      baseDelayMs: 1,
      random: () => 0,
    }),
  };
}

describe("PutRecord", () => {
  test("base64-encodes data and sends the partition key", async () => {
    const { calls, client } = startFirehose();
    const result = await client.putRecord({ deliveryStreamName: "events", data: '{"a":1}', partitionKey: "pk-1" });
    expect(result).toEqual({ recordId: "rec-1", encrypted: false });
    expect(calls[0]!.target).toBe("Firehose_20150804.PutRecord");
    const record = calls[0]!.body.Record as { Data: string; PartitionKey: string };
    expect(Buffer.from(record.Data, "base64").toString()).toBe('{"a":1}');
    expect(record.PartitionKey).toBe("pk-1");
  });

  test("accepts binary payloads", async () => {
    const { calls, client } = startFirehose();
    await client.putRecord({ deliveryStreamName: "events", data: new Uint8Array([0, 1, 2, 255]) });
    const record = calls[0]!.body.Record as { Data: string };
    expect([...Buffer.from(record.Data, "base64")]).toEqual([0, 1, 2, 255]);
  });
});

describe("PutRecordBatch", () => {
  test("reports per-record responses", async () => {
    const { calls, client } = startFirehose({ failRecords: () => ["bad"] });
    const result = await client.putRecordBatch({
      deliveryStreamName: "events",
      records: [{ data: "good" }, { data: "bad" }],
    });
    expect(result.failedPutCount).toBe(1);
    expect(result.requestResponses[0]).toEqual({ recordId: "rec-0", errorCode: undefined, errorMessage: undefined });
    expect(result.requestResponses[1]!.errorCode).toBe("ServiceUnavailableException");
    expect((calls[0]!.body.Records as unknown[]).length).toBe(2);
  });

  test("retries only the failed records and keeps the original order", async () => {
    const { batches, client } = startFirehose({
      failRecords: (attempt, records) => (attempt === 1 ? [records[1]!] : []),
    });
    const result = await client.putRecordBatchWithRetry({
      deliveryStreamName: "events",
      records: [{ data: "a" }, { data: "b" }, { data: "c" }],
    });
    expect(batches[0]).toEqual(["a", "b", "c"]);
    expect(batches[1]).toEqual(["b"]);
    expect(result.attempts).toBe(2);
    expect(result.failedPutCount).toBe(0);
    expect(result.requestResponses.map((entry) => entry.recordId)).toEqual(["rec-0", "rec-0", "rec-2"]);
  });

  test("gives up after the retry budget and reports remaining failures", async () => {
    const { batches, client } = startFirehose({ failRecords: (_attempt, records) => records });
    const retries: number[] = [];
    const result = await client.putRecordBatchWithRetry(
      { deliveryStreamName: "events", records: [{ data: "x" }] },
      { maxRetries: 2, baseDelayMs: 1, onRetry: (info) => retries.push(info.failed) },
    );
    expect(batches).toHaveLength(3);
    expect(retries).toEqual([1, 1]);
    expect(result.failedPutCount).toBe(1);
    expect(result.failures[0]).toMatchObject({ index: 0, entry: { errorCode: "ServiceUnavailableException" } });
  });

  test("validates batch size limits before calling the service", async () => {
    const { calls, client } = startFirehose();
    await expect(client.putRecordBatch({ deliveryStreamName: "events", records: [] })).rejects.toThrow(/at least one record/);
    const tooMany = Array.from({ length: 501 }, () => ({ data: "x" }));
    await expect(client.putRecordBatch({ deliveryStreamName: "events", records: tooMany })).rejects.toThrow(/at most 500/);
    await expect(
      client.putRecordBatch({ deliveryStreamName: "events", records: [{ data: new Uint8Array(1024 * 1024 + 1) }] }),
    ).rejects.toThrow(/byte limit/);
    expect(calls).toHaveLength(0);
  });
});

describe("stream management", () => {
  test("createDeliveryStream maps destination configuration", async () => {
    const { calls, client } = startFirehose();
    const result = await client.createDeliveryStream({
      deliveryStreamName: "events",
      s3DestinationConfiguration: {
        bucketARN: "arn:aws:s3:::logs",
        roleARN: "arn:aws:iam::1:role/firehose",
        prefix: "raw/",
        bufferingHints: { sizeInMBs: 5, intervalInSeconds: 60 },
        compressionFormat: "GZIP",
        cloudWatchLoggingOptions: { enabled: true, logGroupName: "logs", logStreamName: "firehose" },
      },
      tags: [{ key: "team", value: "data" }],
    });
    expect(result.deliveryStreamARN).toContain("deliverystream/events");
    const payload = calls[0]!.body as Record<string, Record<string, unknown>>;
    expect(payload.S3DestinationConfiguration).toMatchObject({
      BucketARN: "arn:aws:s3:::logs",
      RoleARN: "arn:aws:iam::1:role/firehose",
      Prefix: "raw/",
      BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 60 },
      CompressionFormat: "GZIP",
    });
    expect(payload.Tags as unknown as Array<{ Key: string; Value: string }>).toEqual([{ Key: "team", Value: "data" }]);
  });

  test("createDeliveryStream requires a destination", async () => {
    const { client } = startFirehose();
    await expect(client.createDeliveryStream({ deliveryStreamName: "empty" })).rejects.toThrow(/destination configuration/);
  });

  test("describeDeliveryStream flattens destination details", async () => {
    const { client } = startFirehose();
    const description = await client.describeDeliveryStream("events");
    expect(description).toMatchObject({
      deliveryStreamName: "events",
      deliveryStreamStatus: "ACTIVE",
      versionId: "3",
      hasMoreDestinations: false,
    });
    expect(description.createTimestamp).toBeInstanceOf(Date);
    expect(description.destinations[0]).toEqual({
      destinationId: "destinationId-000000000001",
      s3Bucket: "arn:aws:s3:::logs",
      s3Prefix: "raw/",
      roleARN: "arn:aws:iam::1:role/firehose",
    });
  });

  test("listDeliveryStreams paginates", async () => {
    const { calls, client } = startFirehose({ pageSize: 2 });
    const names: string[] = [];
    for await (const page of client.paginateDeliveryStreams()) names.push(...page);
    expect(names).toEqual(["events", "metrics", "audit", "traces"]);
    expect(calls.at(-1)!.body.ExclusiveStartDeliveryStreamName).toBe("metrics");
  });

  test("tags, deletes and toggles encryption", async () => {
    const { calls, client } = startFirehose();
    expect(await client.listTagsForDeliveryStream("events")).toEqual([{ key: "team", value: "data" }]);
    await client.tagDeliveryStream("events", [{ key: "env", value: "prod" }]);
    await client.deleteDeliveryStream("events", { allowForceDelete: true });
    await client.startDeliveryStreamEncryption("events");
    await client.stopDeliveryStreamEncryption("events");
    expect(calls.map((call) => call.target)).toEqual([
      "Firehose_20150804.ListTagsForDeliveryStream",
      "Firehose_20150804.TagDeliveryStream",
      "Firehose_20150804.DeleteDeliveryStream",
      "Firehose_20150804.StartDeliveryStreamEncryption",
      "Firehose_20150804.StopDeliveryStreamEncryption",
    ]);
    expect(calls[1]!.body.Tags).toEqual([{ Key: "env", Value: "prod" }]);
    expect(calls[2]!.body.AllowForceDelete).toBe(true);
  });

  test("maps service errors", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(JSON.stringify({ __type: "ResourceNotFoundException", message: "no such stream" }), {
          status: 400,
          headers: { "content-type": "application/x-amz-json-1.1" },
        }),
    });
    servers.push(server);
    const client = new FirehoseClient({ region: "us-east-1", endpoint: `http://127.0.0.1:${server.port}`, credentials });
    const error = (await client.putRecord({ deliveryStreamName: "missing", data: "x" }).catch((e) => e)) as AwsServiceError;
    expect(error.code).toBe("ResourceNotFoundException");
    expect(error.message).toBe("no such stream");
  });
});

describe("RecordBatcher", () => {
  test("flushes when the record count is reached", async () => {
    const { batches, client } = startFirehose();
    const batcher = new RecordBatcher(client, { deliveryStreamName: "events", maxRecords: 3, flushIntervalMs: 0 });
    await batcher.put({ data: "a" });
    await batcher.put({ data: "b" });
    expect(batcher.snapshot().bufferLength).toBe(2);
    await batcher.put({ data: "c" });
    expect(batches).toEqual([["a", "b", "c"]]);
    expect(batcher.snapshot()).toMatchObject({ recordsAccepted: 3, recordsFlushed: 3, flushes: 1, bufferLength: 0 });
  });

  test("flushes when the byte budget is reached", async () => {
    const { batches, client } = startFirehose();
    const batcher = new RecordBatcher(client, { deliveryStreamName: "events", maxBytes: 4, flushIntervalMs: 0 });
    await batcher.put({ data: "ab" });
    await batcher.put({ data: "cd" });
    expect(batches).toEqual([["ab", "cd"]]);
  });

  test("flushes on the timer and reports failures", async () => {
    const { batches, client } = startFirehose({ failRecords: (_attempt, records) => records.filter((record) => record === "bad") });
    const failures: string[] = [];
    const batcher = new RecordBatcher(client, {
      deliveryStreamName: "events",
      flushIntervalMs: 10,
      maxRetries: 1,
      onError: (failure) => failures.push(new TextDecoder().decode(failure.record.data as Uint8Array)),
    });
    await batcher.put({ data: "good" });
    await batcher.put({ data: "bad" });
    await Bun.sleep(30);
    await batcher.close();
    expect(batches[0]).toEqual(["good", "bad"]);
    expect(failures).toEqual(["bad"]);
    expect(batcher.snapshot().recordsFailed).toBe(1);
  });

  test("close drains buffered records and rejects later writes", async () => {
    const { batches, client } = startFirehose();
    const batcher = new RecordBatcher(client, { deliveryStreamName: "events", maxRecords: 100, flushIntervalMs: 0 });
    await batcher.put({ data: "x" });
    await batcher.put({ data: "y" });
    await batcher.close();
    expect(batches).toEqual([["x", "y"]]);
    await expect(batcher.put({ data: "z" })).rejects.toThrow(/closed/);
  });

  test("rejects oversized records and invalid configuration", async () => {
    const { client } = startFirehose();
    const batcher = new RecordBatcher(client, { deliveryStreamName: "events", flushIntervalMs: 0 });
    await expect(batcher.put({ data: new Uint8Array(1024 * 1024 + 1) })).rejects.toThrow(/byte limit/);
    expect(() => new RecordBatcher(client, { deliveryStreamName: "events", maxRecords: 501 })).toThrow(/cannot exceed 500/);
    expect(() => new RecordBatcher(client, { deliveryStreamName: "" })).toThrow(/deliveryStreamName is required/);
  });
});
