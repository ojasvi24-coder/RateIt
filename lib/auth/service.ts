import { prisma } from "@/lib/db";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./password";
import { validateLogin, validateSignup } from "./validation";
import type { Session } from "./session";

/** Account creation and sign in. One query each (sign up is one insert). */

export type AuthResult =
  | { ok: true; session: Session }
  | { ok: false; error: string; field?: "email" | "password" | "displayName"; status: number };

export async function signUp(input: unknown): Promise<AuthResult> {
  const valid = validateSignup(input);
  if (!valid.ok) return { ok: false, error: valid.error, field: valid.field, status: 422 };
  const { email, password, displayName } = valid.value;
  try {
    const user = await prisma.user.create({
      data: { email, displayName, passwordHash: await hashPassword(password) },
      select: { id: true, displayName: true },
    });
    return { ok: true, session: { userId: user.id, name: user.displayName } };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      return { ok: false, error: "An account with that email already exists. Try signing in.", field: "email", status: 409 };
    }
    throw error;
  }
}

export async function signIn(input: unknown): Promise<AuthResult> {
  const valid = validateLogin(input);
  if (!valid) return { ok: false, error: "Enter your email and password.", status: 422 };
  const user = await prisma.user.findUnique({ where: { email: valid.email }, select: { id: true, displayName: true, passwordHash: true } });
  const matches = await verifyPassword(valid.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) return { ok: false, error: "That email and password do not match.", status: 401 };
  return { ok: true, session: { userId: user.id, name: user.displayName } };
}
