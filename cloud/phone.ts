// Deploy as callscribe/index.ts alongside _shared/cloud.ts for a cloud-only installation.
import { ingest, reply } from "../_shared/cloud.ts";
Deno.serve(async (req) => {
  if (req.method !== "POST" || req.headers.has("x-operation"))
    return reply({}, 405);
  try {
    return await ingest(req, true);
  } catch {
    return reply({ error: "Phone sync failed" }, 502);
  }
});
