import { createHash, timingSafeEqual } from "crypto";

/**
 * Test sign-in for the test site only: lets testers sign in as fake "persona" users (CEO, CFO, Head Innovation, ...) with one
 * shared test password, so every approval step can be tried without borrowing real executives' Microsoft accounts.
 *
 * It exists ONLY when all of these hold, otherwise it is not even registered with the sign-in system:
 *   - APP_ENV=staging (the test site)
 *   - TEST_LOGIN_ENABLED=true
 *   - TEST_LOGIN_PASSWORD is set and at least 12 characters
 * and it only ever works for addresses in the test domain (default "doa.test", a reserved name that cannot be a real mailbox),
 * so it can never be used to sign in as a real person. Real users keep signing in with Microsoft.
 */

type Env = Record<string, string | undefined>;

export const MIN_TEST_PASSWORD_LENGTH = 12;
const MAX_FAILURES = 5;
const WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_MAX_FAILURES = 50;

export function testLoginEnabled(env: Env = process.env): boolean {
  return (
    env.APP_ENV?.trim().toLowerCase() === "staging" &&
    env.TEST_LOGIN_ENABLED?.trim().toLowerCase() === "true" &&
    (env.TEST_LOGIN_PASSWORD ?? "").length >= MIN_TEST_PASSWORD_LENGTH
  );
}

export function testLoginDomain(env: Env = process.env): string {
  return (env.TEST_LOGIN_DOMAIN?.trim().toLowerCase() || "doa.test").replace(/^@/, "");
}

export function isTestPersonaEmail(email: string, env: Env = process.env): boolean {
  return email.trim().toLowerCase().endsWith(`@${testLoginDomain(env)}`);
}

/** Compares in constant time, by hashing both sides to the same length first. */
export function passwordMatches(input: string, env: Env = process.env): boolean {
  const expected = env.TEST_LOGIN_PASSWORD ?? "";
  if (!expected) return false;
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// Slows down password guessing: a few failures per person, and a cap across everyone. Kept in memory (resets on restart).
const failures: Record<string, number[]> = {};
let globalFailures: number[] = [];

function recent(times: number[], now: number) {
  return times.filter((t) => now - t < WINDOW_MS);
}

export function resetTestLoginLimits() {
  for (const key of Object.keys(failures)) delete failures[key];
  globalFailures = [];
}

/** True when this sign-in attempt is allowed. Wrong passwords count against the person and against everyone. */
export function checkTestLogin(email: string, password: string, env: Env = process.env, now: number = Date.now()): boolean {
  if (!testLoginEnabled(env)) return false;
  const key = email.trim().toLowerCase();
  failures[key] = recent(failures[key] ?? [], now);
  globalFailures = recent(globalFailures, now);
  if (failures[key].length >= MAX_FAILURES || globalFailures.length >= GLOBAL_MAX_FAILURES) return false;

  const ok = isTestPersonaEmail(key, env) && passwordMatches(password, env);
  if (!ok) {
    failures[key].push(now);
    globalFailures.push(now);
  }
  return ok;
}
