const hosted =
  process.env.VERCEL === "1" || process.env.CALLSCRIBE_FRONTEND_ONLY === "1";
const cloud =
  !!process.env.CALLSCRIBE_CLOUD_KEY && !!process.env.CALLSCRIBE_SUPABASE_URL;
export default hosted
  ? {
      pageExtensions: ["jsx", "tsx"],
      serverExternalPackages: [
        "@ffmpeg-installer/ffmpeg",
        "@ffmpeg-installer/linux-x64",
      ],
      outputFileTracingIncludes: {
        "/cloud/*": [
          "./node_modules/@ffmpeg-installer/linux-x64/**",
          "./node_modules/@ffmpeg-installer/ffmpeg/**",
        ],
      },
      env: { NEXT_PUBLIC_CALLSCRIBE_SAMPLE: cloud ? "0" : "1" },
      async rewrites() {
        return cloud
          ? [{ source: "/api/:resource", destination: "/cloud/:resource" }]
          : [];
      },
    }
  : { serverExternalPackages: ["@ffmpeg-installer/ffmpeg"] };
