import { timingSafeEqual } from "node:crypto";
const expected = new TextEncoder().encode(
  Deno.env.get("CALLSCRIBE_KEY_DIGEST") || "",
);
import { digest, reply, trusted, ingest } from "../_shared/cloud.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return reply({});
  if (req.method !== "POST") return reply({}, 405);
  try {
    const token = req.headers.get("authorization") || "";
    if (
      token.startsWith("Bearer ") &&
      expected.length === 64 &&
      timingSafeEqual(
        new TextEncoder().encode(await digest(token.slice(7))),
        expected,
      )
    )
      return await trusted(req);
    return await ingest(req, false);
  } catch {
    return reply({ error: "Cloud operation failed" }, 502);
  }
});
