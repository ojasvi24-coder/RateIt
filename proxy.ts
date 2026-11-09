import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Gates /admin and /api/admin behind a single shared token (ADMIN_ACCESS_TOKEN). This is
 * not a real auth system (no accounts, no roles) since no auth provider is wired up in
 * this app; see DECISIONS.md for the documented path to real auth. It exists so the
 * ingestion/admin surface is not wide open on a deployed instance.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/admin");
  const isAdminPage = pathname.startsWith("/admin");
  if (!isApi && !isAdminPage) return NextResponse.next();

  const adminToken = process.env.ADMIN_ACCESS_TOKEN;

  if (!adminToken) {
    if (isApi) {
      return NextResponse.json(
        { error: "Admin access is not configured on this server. Set ADMIN_ACCESS_TOKEN." },
        { status: 503 },
      );
    }
    if (pathname === "/admin/not-configured") return NextResponse.next();
    return NextResponse.redirect(new URL("/admin/not-configured", request.url));
  }

  if (pathname === "/admin/login" || pathname === "/api/admin/login") {
    return NextResponse.next();
  }

  const headerToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const cookieToken = request.cookies.get("admin_token")?.value;
  const presentedToken = headerToken ?? cookieToken;

  if (presentedToken !== adminToken) {
    if (isApi) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    const loginUrl = new URL("/admin/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
