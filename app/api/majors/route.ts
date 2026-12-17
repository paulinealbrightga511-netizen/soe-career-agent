import { NextResponse } from "next/server";
import { majorGroups } from "@/lib/majors";

export const runtime = "nodejs";
export const dynamic = "force-static";

export async function GET() {
  return NextResponse.json({ groups: majorGroups() });
}
