// Pure helpers for the email-confirmation callback, kept separate so they can be unit-tested.
export type CallbackParams =
  | { kind: "error"; reason: "expired" | "denied" | "generic" }
  | { kind: "code"; code: string }
  | { kind: "tokens" }
  | { kind: "none" };

export function parseCallbackUrl(search: string, hash: string): CallbackParams {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const h = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const err = q.get("error") ?? h.get("error");
  const errCode = q.get("error_code") ?? h.get("error_code") ?? "";
  const errDesc = (q.get("error_description") ?? h.get("error_description") ?? "").toLowerCase();
  if (err || errCode) {
    if (errCode === "otp_expired" || errDesc.includes("expired") || errDesc.includes("invalid")) return { kind: "error", reason: "expired" };
    if (err === "access_denied") return { kind: "error", reason: "denied" };
    return { kind: "error", reason: "generic" };
  }
  const code = q.get("code");
  if (code) return { kind: "code", code };
  if (h.get("access_token")) return { kind: "tokens" };
  return { kind: "none" };
}

export const RESEND_COOLDOWN_SECONDS = 60;
