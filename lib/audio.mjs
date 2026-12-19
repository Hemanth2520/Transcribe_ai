import installer from "@ffmpeg-installer/ffmpeg";
import { spawn } from "node:child_process";
export const ffmpeg = process.env.FFMPEG_PATH || installer.path;
export function normalizeAudio(audio) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "pipe",
        "-format_whitelist",
        "amr,aac,mov,mp4,m4a,3gp,3g2,mj2",
        "-i",
        "pipe:0",
        "-map",
        "0:a:0",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "48k",
        "-f",
        "mp3",
        "pipe:1",
      ],
      { windowsHide: true, timeout: 180000 },
    );
    let length = 0;
    const chunks = [];
    proc.stdout.on("data", (data) => {
      length += data.length;
      if (length > 24000000) proc.kill();
      else chunks.push(data);
    });
    proc.stderr.resume();
    proc.stdin.on("error", () => {});
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (length > 24000000)
        return reject(
          Error(
            "Converted recording exceeds 24 MB. Split the call before uploading.",
          ),
        );
      if (code !== 0 || length < 100)
        return reject(
          Error(
            "Could not decode phone audio. Check that the recording is complete and contains AAC or AMR audio.",
          ),
        );
      resolve(Buffer.concat(chunks));
    });
    proc.stdin.end(audio);
  });
}
