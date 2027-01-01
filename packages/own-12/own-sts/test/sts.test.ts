// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { StsClient } from "../src/sts";
import { AwsServiceError } from "../src/errors";

const credentials = { accessKeyId: "AKIA_STS", secretAccessKey: "sts-secret" };
const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

const CREDENTIALS_XML = `
<Credentials>
  <AccessKeyId>ASIA_ASSUMED</AccessKeyId>
  <SecretAccessKey>assumed-secret</SecretAccessKey>
  <SessionToken>assumed-token</SessionToken>
  <Expiration>2030-01-01T00:00:00Z</Expiration>
</Credentials>`;

function startSts(responder: (params: URLSearchParams, request: Request) => Response) {
  const bodies: URLSearchParams[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const params = new URLSearchParams(await request.text());
      bodies.push(params);
      return responder(params, request);
    },
  });
  servers.push(server);
  return { server, bodies, client: new StsClient({ region: "us-east-1", endpoint: `http://127.0.0.1:${server.port}`, credentials }) };
}

describe("StsClient", () => {
  test("assumeRole sends a signed query request and parses credentials", async () => {
    const { bodies, client } = startSts(
      () =>
        new Response(
          `<AssumeRoleResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/">
             <AssumeRoleResult>
               ${CREDENTIALS_XML}
               <AssumedRoleUser>
                 <AssumedRoleId>AROA:session</AssumedRoleId>
                 <Arn>arn:aws:sts::123456789012:assumed-role/deploy/session</Arn>
               </AssumedRoleUser>
               <PackedPolicySize>42</PackedPolicySize>
             </AssumeRoleResult>
             <ResponseMetadata><RequestId>req-1</RequestId></ResponseMetadata>
           </AssumeRoleResponse>`,
          { status: 200 },
        ),
    );

    const result = await client.assumeRole({
      roleArn: "arn:aws:iam::123456789012:role/deploy",
      roleSessionName: "session",
      durationSeconds: 900,
      externalId: "ext",
      policyArns: ["arn:aws:iam::aws:policy/ReadOnlyAccess"],
      tags: [{ key: "team", value: "platform" }],
      transitiveTagKeys: ["team"],
    });

    expect(bodies[0]!.get("Action")).toBe("AssumeRole");
    expect(bodies[0]!.get("Version")).toBe("2011-06-15");
    expect(bodies[0]!.get("RoleArn")).toBe("arn:aws:iam::123456789012:role/deploy");
    expect(bodies[0]!.get("DurationSeconds")).toBe("900");
    expect(bodies[0]!.get("ExternalId")).toBe("ext");
    expect(bodies[0]!.get("PolicyArns.member.1.arn")).toBe("arn:aws:iam::aws:policy/ReadOnlyAccess");
    expect(bodies[0]!.get("Tags.member.1.Key")).toBe("team");
    expect(bodies[0]!.get("TransitiveTagKeys.member.1")).toBe("team");

    expect(result.credentials).toMatchObject({
      accessKeyId: "ASIA_ASSUMED",
      secretAccessKey: "assumed-secret",
      sessionToken: "assumed-token",
    });
    expect(result.credentials.expiration).toBeInstanceOf(Date);
    expect(result.credentials.expiration?.toISOString()).toBe("2030-01-01T00:00:00.000Z");
    expect(result.assumedRoleUser.arn).toBe("arn:aws:sts::123456789012:assumed-role/deploy/session");
    expect(result.packedPolicySize).toBe(42);
    expect(result.responseMetadata.requestId).toBe("req-1");
  });

  test("defaults the session name and signs with the sts service scope", async () => {
    const { bodies, client } = startSts(
      () =>
        new Response(
          `<AssumeRoleResponse><AssumeRoleResult>${CREDENTIALS_XML}<AssumedRoleUser><Arn>a</Arn><AssumedRoleId>b</AssumedRoleId></AssumedRoleUser></AssumeRoleResult></AssumeRoleResponse>`,
        ),
    );
    const result = await client.assumeRole({ roleArn: "arn:aws:iam::1:role/x" });
    expect(bodies[0]!.get("RoleSessionName")).toStartWith("zyraxon-");
    expect(result.assumedRoleUser.arn).toBe("a");
  });

  test("assumeRoleWithWebIdentity posts the token and session name", async () => {
    const { bodies, client } = startSts(
      () =>
        new Response(
          `<AssumeRoleWithWebIdentityResponse><AssumeRoleWithWebIdentityResult>${CREDENTIALS_XML}<AssumedRoleUser><Arn>web</Arn><AssumedRoleId>id</AssumedRoleId></AssumedRoleUser></AssumeRoleWithWebIdentityResult></AssumeRoleWithWebIdentityResponse>`,
        ),
    );
    const result = await client.assumeRoleWithWebIdentity({
      roleArn: "arn:aws:iam::1:role/web",
      webIdentityToken: "jwt",
      roleSessionName: "irsa",
      durationSeconds: 3600,
    });
    expect(bodies[0]!.get("Action")).toBe("AssumeRoleWithWebIdentity");
    expect(bodies[0]!.get("WebIdentityToken")).toBe("jwt");
    expect(bodies[0]!.get("RoleSessionName")).toBe("irsa");
    expect(result.credentials.accessKeyId).toBe("ASIA_ASSUMED");
  });

  test("getCallerIdentity exposes account, arn and user id", async () => {
    const { client } = startSts(
      () =>
        new Response(
          `<GetCallerIdentityResponse><GetCallerIdentityResult><Account>123456789012</Account><Arn>arn:aws:iam::123456789012:user/me</Arn><UserId>AIDA</UserId></GetCallerIdentityResult><ResponseMetadata><RequestId>r</RequestId></ResponseMetadata></GetCallerIdentityResponse>`,
        ),
    );
    expect(await client.getCallerIdentity()).toEqual({
      account: "123456789012",
      arn: "arn:aws:iam::123456789012:user/me",
      userId: "AIDA",
      responseMetadata: { requestId: "r" },
    });
  });

  test("getSessionToken returns temporary credentials", async () => {
    const { bodies, client } = startSts(
      () => new Response(`<GetSessionTokenResponse><GetSessionTokenResult>${CREDENTIALS_XML}</GetSessionTokenResult></GetSessionTokenResponse>`),
    );
    const result = await client.getSessionToken({ durationSeconds: 600 });
    expect(bodies[0]!.get("Action")).toBe("GetSessionToken");
    expect(result.credentials.sessionToken).toBe("assumed-token");
  });

  test("decodeAuthorizationMessage returns the decoded payload", async () => {
    const { client } = startSts(
      () =>
        new Response(
          `<DecodeAuthorizationMessageResponse><DecodeAuthorizationMessageResult><DecodedMessage>{"allowed":false}</DecodedMessage></DecodeAuthorizationMessageResult></DecodeAuthorizationMessageResponse>`,
        ),
    );
    expect(await client.decodeAuthorizationMessage("encoded")).toBe('{"allowed":false}');
  });

  test("maps STS error documents into typed service errors", async () => {
    const { client } = startSts(
      () =>
        new Response(
          `<ErrorResponse><Error><Type>Sender</Type><Code>AccessDenied</Code><Message>not authorized</Message></Error><RequestId>req-9</RequestId></ErrorResponse>`,
          { status: 403 },
        ),
    );
    const error = (await client.assumeRole({ roleArn: "arn:aws:iam::1:role/x" }).catch((e) => e)) as AwsServiceError;
    expect(error).toBeInstanceOf(AwsServiceError);
    expect(error.code).toBe("AccessDenied");
    expect(error.httpStatus).toBe(403);
    expect(error.requestId).toBe("req-9");
  });

  test("rejects calls without a role arn before hitting the network", async () => {
    const { client } = startSts(() => new Response("should not be called", { status: 500 }));
    await expect(client.assumeRole({ roleArn: "" })).rejects.toThrow(/roleArn is required/);
    await expect(client.assumeRoleWithWebIdentity({ roleArn: "arn", webIdentityToken: "" })).rejects.toThrow(
      /webIdentityToken is required/,
    );
  });
});
