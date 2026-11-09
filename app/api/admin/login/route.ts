import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const formData = await request.formData();
  const token = formData.get("token");
  const next = (formData.get("next") as string) || "/admin";

  const adminToken = process.env.ADMIN_ACCESS_TOKEN;
  if (!adminToken || typeof token !== "string" || token !== adminToken) {
    const url = new URL("/admin/login", request.url);
    url.searchParams.set("error", "1");
    if (next) url.searchParams.set("next", next);
    return NextResponse.redirect(url, { status: 303 });
  }

  const response = NextResponse.redirect(new URL(next, request.url), { status: 303 });
  response.cookies.set("admin_token", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return response;
}
