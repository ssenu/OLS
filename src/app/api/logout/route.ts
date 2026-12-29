import { forbidden, sameOrigin } from "../../../server/http";
import { sessionCookie } from "../../../server/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbidden();
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(null) } });
}
