import { NextResponse } from "next/server";
import { applySession, getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * S03：先建立服务端会话，再做需要幂等的写操作。
 * 这样 interview/start 等接口的幂等键从第一次请求起就有可靠 sid，
 * 响应丢失后重试可以拿到同一结果，不会新建第二个会话。
 */
export async function GET(req: Request) {
  const s = getSession(req);
  const res = NextResponse.json(
    { ok: true, established: s.isNew },
    { headers: { "Cache-Control": "no-store" } },
  );
  applySession(res, req, s);
  return res;
}
