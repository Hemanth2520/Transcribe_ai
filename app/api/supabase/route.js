import {
  session,
  allowed,
  denied,
  scope,
  accounts,
  describe,
} from "../../../lib/accounts.mjs";
import { readFileSync } from "node:fs";
import {
  current,
  endpoint,
  relay,
  connect,
  fingerprint,
  project,
} from "../../../lib/relay.mjs";
import { PrismaClient } from "@prisma/client";
const db = (globalThis.callDb ??= new PrismaClient());
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(req) {
  if (!session(req)?.admin || !allowed(req)) return denied();
  if (
    req.headers.get("x-phone-settings") !== "1" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return reply({}, 403);
  const { action, input } = await req.json();
  let ref;
  try {
    ref = project(input);
  } catch {
    return reply(
      { error: "Enter the project URL or its 20-character reference." },
      400,
    );
  }
  if (process.env.SUPABASE_URL && ref !== project(process.env.SUPABASE_URL))
    return reply(
      { error: "Use the Supabase project configured in .env." },
      400,
    );
  if (current() && current() !== ref)
    return reply({ error: "A project is already configured." }, 409);
  if (action === "source") {
    let previous = fingerprint(ref);
    try {
      const saved = readFileSync(".callscribe/previous-" + ref, "utf8").trim();
      if (/^[a-f0-9]{64}$/.test(saved)) previous = saved;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const template = readFileSync(
      "supabase/functions/callscribe/index.ts",
      "utf8",
    );
    return reply({
      source: template.replace("WEBSITE_KEY_DIGEST", fingerprint(ref)).replaceAll("PREVIOUS_KEY_DIGEST", previous),
      endpoint: endpoint(ref),
    });
  }
  if (action !== "connect") return reply({}, 400);
  if (!current() && (await db.phone.count()))
    return reply(
      { error: "Disconnect the existing phone before switching to Supabase." },
      409,
    );
  try {
    const result = await relay(ref, "setup");
    if (result.bucket !== "callscribe-" + fingerprint(ref).slice(0, 16))
      throw Error();
    await relay(ref, "list");
    connect(ref);
    return reply({ ok: true });
  } catch {
    return reply(
      {
        error:
          "Could not verify storage. Check the project URL, deploy the generated function as callscribe and disable gateway JWT verification for that function only.",
      },
      502,
    );
  }
}
