import { NextResponse } from "next/server";
import { runHealthChecks } from "@/server/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks = await runHealthChecks();
  const ok = checks.every((c) => c.ok);
  return NextResponse.json({ ok, checks, commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
