import { introSchema } from "../../../lib/post-schema";
import { handle, readInput, SMALL_BODY } from "../../../server/http";
import { setIntro } from "../../../server/settings";

export const PUT = handle(async (req) => {
  const input = await readInput(req, SMALL_BODY, introSchema);
  if (input instanceof Response) return input;
  setIntro(input.intro);
  return Response.json({ intro: input.intro });
});
