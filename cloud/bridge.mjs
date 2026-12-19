export function bridge(base, key) {
  const endpoint = base + "/functions/v1/cs-cloud";
  async function call(payload, path, type) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": type || "application/json",
        ...(path ? { "x-object": path } : {}),
      },
      body: path ? payload : JSON.stringify(payload),
      cache: "no-store",
    });
    if (!response.ok)
      throw Error("Cloud request failed (" + response.status + ")");
    return response.json();
  }
  const db = (table, query = {}, method = "GET", data, prefer) =>
    call({ table, query, method, data, prefer });
  return { call, db, endpoint };
}
