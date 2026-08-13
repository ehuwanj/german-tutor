import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AuthUser {
  userId: string;
}
export interface AuthVerifier {
  verify(authorization: string | undefined): Promise<AuthUser>;
}
export class AuthenticationError extends Error {}

export function createJwksVerifier(input: {
  jwksUrl?: string | undefined;
  issuer?: string | undefined;
}): AuthVerifier {
  if (!input.jwksUrl)
    return {
      verify: async () => {
        throw new AuthenticationError("Authentication is not configured");
      },
    };
  const jwks = createRemoteJWKSet(new URL(input.jwksUrl));
  return {
    verify: async (authorization) => {
      const match = /^Bearer (.+)$/u.exec(authorization ?? "");
      if (!match) throw new AuthenticationError("Missing bearer token");
      try {
        const result = await jwtVerify(match[1]!, jwks, {
          ...(input.issuer ? { issuer: input.issuer } : {}),
          audience: "authenticated",
        });
        if (!result.payload.sub) throw new Error("missing sub");
        return { userId: result.payload.sub };
      } catch {
        throw new AuthenticationError("Invalid or expired token");
      }
    },
  };
}
