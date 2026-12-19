import { digest, reply, trusted, ingest } from "../_shared/cloud.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return reply({});
  if (req.method !== "POST") return reply({}, 405);
  try {
    const token = req.headers.get("authorization") || "";
    if (
      token.startsWith("Bearer ") &&
      (await digest(token.slice(7))) === "CLOUD_KEY_DIGEST"
    )
      return await trusted(req);
    return await ingest(req, false);
  } catch {
    return reply({ error: "Cloud operation failed" }, 502);
  }
});
