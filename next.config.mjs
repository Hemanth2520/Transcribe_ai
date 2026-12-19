const hosted =
  process.env.VERCEL === "1" || process.env.CALLSCRIBE_FRONTEND_ONLY === "1";
function backendOrigin() {
  const value = process.env.CALLSCRIBE_API_ORIGIN;
  if (!value)
    throw new Error(
      "Set CALLSCRIBE_API_ORIGIN to the HTTPS origin of the CallScribe server before deploying the dashboard.",
    );
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== value.replace(/\/$/, "") ||
    [
      "localhost",
      "127.0.0.1",
      "[::1]",
      process.env.VERCEL_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ].includes(url.host)
  ) {
    throw new Error(
      "CALLSCRIBE_API_ORIGIN must be a separate public HTTPS origin without a path or credentials.",
    );
  }
  return url.origin;
}
export default hosted
  ? {
      // UI entries use .jsx. Keep the .js SQLite routes on the persistent server.
      env: {
        NEXT_PUBLIC_CALLSCRIBE_SAMPLE: process.env.CALLSCRIBE_API_ORIGIN
          ? "0"
          : "1",
      },
      pageExtensions: ["jsx", "tsx"],
      async rewrites() {
        if (!process.env.CALLSCRIBE_API_ORIGIN) return [];
        return [
          {
            source: "/api/:path*",
            destination: backendOrigin() + "/api/:path*",
          },
        ];
      },
    }
  : {};
