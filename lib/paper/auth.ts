import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * The token travels in the Authorization header, never a cookie, so another site cannot send it for the operator (CSRF).
 * Without a configured token of at least 16 characters every command is refused.
 */
export function operatorAccess(request: Request, token = process.env.OPERATOR_TOKEN): "ok" | "disabled" | "denied" {
  if (!token || token.length < 16) return "disabled";
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  return given && timingSafeEqual(digest(given), digest(token)) ? "ok" : "denied";
}
