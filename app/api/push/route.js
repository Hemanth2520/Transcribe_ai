import { POST as ingest } from "../calls/route";
export async function POST(request) {
  if (
    !process.env.PUSH_TOKEN ||
    request.headers.get("authorization") !== "Bearer " + process.env.PUSH_TOKEN
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  return ingest(request);
}
