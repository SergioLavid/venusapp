import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "@/routeTree.gen";
import { parseCallbackUrl } from "@/lib/auth-callback";

describe("parseCallbackUrl", () => {
  it("reads the PKCE code", () => {
    expect(parseCallbackUrl("?code=abc", "")).toEqual({ kind: "code", code: "abc" });
  });
  it("detects expired or used links", () => {
    expect(parseCallbackUrl("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toEqual({ kind: "error", reason: "expired" });
  });
  it("treats other errors as generic, never as a session", () => {
    expect(parseCallbackUrl("?error=server_error&code=abc", "")).toEqual({ kind: "error", reason: "generic" });
  });
  it("detects implicit-flow tokens and empty urls", () => {
    expect(parseCallbackUrl("", "#access_token=x&type=signup")).toEqual({ kind: "tokens" });
    expect(parseCallbackUrl("", "")).toEqual({ kind: "none" });
  });
});

describe("callback route", () => {
  it("matches /auth/callback as its own page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/auth/callback").at(-1)?.routeId).toBe("/auth_/callback");
  });
});
