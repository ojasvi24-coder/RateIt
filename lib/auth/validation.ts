/** Input rules for sign up and sign in. Pure, so they are tested without a database. */

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string; field: "email" | "password" | "displayName" };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

export function validateSignup(input: unknown): Checked<{ email: string; password: string; displayName: string }> {
  const { email, password, displayName } = (input ?? {}) as Record<string, unknown>;
  const normalized = normalizeEmail(email);
  if (!normalized) return { ok: false, error: "Enter a valid email address.", field: "email" };
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    return { ok: false, error: `Use a password with at least ${MIN_PASSWORD} characters.`, field: "password" };
  }
  if (password.length > MAX_PASSWORD) return { ok: false, error: `Use a password under ${MAX_PASSWORD} characters.`, field: "password" };
  const name = typeof displayName === "string" ? displayName.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > 30) return { ok: false, error: "Choose a display name of 2 to 30 characters.", field: "displayName" };
  if (/https?:|www\.|@|[<>]/i.test(name)) return { ok: false, error: "A display name cannot contain links, @ or angle brackets.", field: "displayName" };
  return { ok: true, value: { email: normalized, password, displayName: name } };
}

export function validateLogin(input: unknown): { email: string; password: string } | null {
  const { email, password } = (input ?? {}) as Record<string, unknown>;
  const normalized = normalizeEmail(email);
  if (!normalized || typeof password !== "string" || password.length === 0 || password.length > MAX_PASSWORD) return null;
  return { email: normalized, password };
}
