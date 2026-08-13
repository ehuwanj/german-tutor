import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuthenticationError, createJwksVerifier } from "../src/auth.js";

describe("Supabase JWKS verification", () => {
  let close: () => Promise<void>;
  let verifier: ReturnType<typeof createJwksVerifier>;
  let valid: string;
  let expired: string;
  let foreign: string;
  beforeAll(async () => {
    const issuer = "http://local.test/auth/v1";
    const pair = await generateKeyPair("RS256");
    const other = await generateKeyPair("RS256");
    const jwk = await exportJWK(pair.publicKey);
    Object.assign(jwk, { kid: "test-key", alg: "RS256", use: "sig" });
    const server = createServer((_request, response) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("missing address");
    verifier = createJwksVerifier({
      jwksUrl: `http://127.0.0.1:${address.port}/jwks`,
      issuer,
    });
    const token = (
      key: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"],
      subject: string,
      expiresIn: string,
      kid: string,
    ) =>
      new SignJWT({ role: "authenticated" })
        .setProtectedHeader({ alg: "RS256", kid })
        .setSubject(subject)
        .setIssuer(issuer)
        .setAudience("authenticated")
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(key);
    valid = await token(
      pair.privateKey,
      "00000000-0000-4000-8000-000000000071",
      "5m",
      "test-key",
    );
    expired = await token(
      pair.privateKey,
      "00000000-0000-4000-8000-000000000071",
      "0s",
      "test-key",
    );
    foreign = await token(
      other.privateKey,
      "00000000-0000-4000-8000-000000000071",
      "5m",
      "foreign-key",
    );
    close = () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
  });
  afterAll(async () => close());
  it("accepts a valid signed access token", async () => {
    await expect(verifier.verify(`Bearer ${valid}`)).resolves.toMatchObject({
      userId: "00000000-0000-4000-8000-000000000071",
    });
  });
  it.each(["", "Bearer malformed"])(
    "rejects missing or malformed token",
    async (header) => {
      await expect(verifier.verify(header)).rejects.toBeInstanceOf(
        AuthenticationError,
      );
    },
  );
  it("rejects expired and foreign signatures", async () => {
    await expect(verifier.verify(`Bearer ${expired}`)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
    await expect(verifier.verify(`Bearer ${foreign}`)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });
});
