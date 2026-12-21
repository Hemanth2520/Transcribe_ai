# CallScribe

A role-based workspace for reviewing recorded calls. Next.js serves the interface and upload endpoints. Prisma stores audio, job status and results in SQLite. One Node worker submits queued audio to a private FastAPI service. The default processor runs Whisper, pyannote segmentation and 3D-Speaker embeddings on the server. Optional providers include Groq, Deepgram, Sarvam and OpenAI.

## Accounts

Open the site and use the code from .callscribe/setup.txt to create your administrator. Sign in with a username or email and password. The Agents page lets the administrator create agent accounts and disable their access. Agents can manage their own uploads. Each agent can pair one phone and see their own synced calls. The administrator can view all recordings, including legacy and push uploads. Sessions expire after 12 hours. Back up .callscribe/users.db with prisma/calls.db and keep .callscribe private. Use HTTPS for remote access.

## Start locally

Use Linux or macOS with FFmpeg, curl, tar, shasum, Node.js 24 and Python 3.12. From the project root run

```sh
npm ci
npm run setup
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cp -n .env.example .env
bash download-models.sh
```

Edit .env before starting. Keep TRANSCRIPTION_PROVIDER=local to use the downloaded models without an AI key. Set PUSH_TOKEN to a long random secret for external ingestion. Keep these secrets server-side. Restart the services after changes. Run each command in its own terminal.

```sh
.venv/bin/uvicorn api:app --host 127.0.0.1 --port 8100
npm run worker
npm run build && npm start -- --hostname 127.0.0.1
```

Open http://localhost:3000. Use npm run dev for development. Run .venv/bin/python -m unittest to check translation alignment with mocked responses.

## Transcription options

Choose a model in Upload recording or when retrying a failed job. Set TRANSCRIPTION_PROVIDER in .env to choose the default for new jobs including Android recordings. Restart Next.js and FastAPI after changing .env. A missing key never triggers a fallback to another cloud provider.

- local (default) uses multilingual Whisper Base via pywhispercpp and sherpa-onnx with pyannote segmentation and 3D-Speaker CAM++ embeddings. FFmpeg converts the audio on the server. Local processing accepts at most one hour and 24 MB. To use another multilingual Whisper model, set WHISPER_MODEL to its local whisper.cpp GGML path. English-only .en models cannot translate. Dominant-language detection and speaker matching by segment overlap are approximate, particularly with simultaneous speech and code switching. Confirm the model license terms before redistribution. The source archive includes a checksum-verified downloader instead of the weights.
- groq and groq-turbo use Whisper Large V3 and Large V3 Turbo respectively. Set GROQ_API_KEY. Both provide timestamps without speaker labels.
- deepgram uses Nova-3 multilingual with speaker detection. Set DEEPGRAM_API_KEY.

These options send audio to the selected service and preserve the spoken language. Excerpts are generated locally. Sentence ranking and action detection work best in English. Provider charges may apply.

- sarvam sends audio to Saaras v4 batch processing in English translation mode with speaker diarization. Set SARVAM_API_KEY from https://dashboard.sarvam.ai/ on the server. Output without speaker metadata is marked accordingly. Test with a short consented sample to confirm service availability and quotas.
- openai sends audio to gpt-4o-transcribe-diarize and text to gpt-4.1-mini for translation and generated notes. Set OPENAI_API_KEY on the server. Paid APIs can incur charges.

Local and Sarvam outputs use ranked English excerpts and possible actions selected by sentence patterns. These are approximate. No transcript is sent to a second AI service in these modes.

## Recording workflow

Use Upload recording to add an AAC, ACC, AMR, MP3, WAV, M4A, MP4 or WebM up to 24 MB. For best browser playback use MP3. Split large or very long calls before upload. The library refreshes every five seconds. Click a speaker turn to play from its timestamp. Export saves English notes and transcript as plain text. Stars for real recordings persist in SQLite. Checklist progress and sample preferences use browser storage. The seven sample calls use scripted English audio and illustrative source language labels. A failed call can be retried with another model.

For automatic uploads, configure a consent-based recording app or telephony integration to send the completed file over HTTPS. A website cannot independently capture native phone calls. Example with PUSH_TOKEN exported in the sender's environment

```sh
curl --fail -H "Authorization: Bearer $PUSH_TOKEN" -F "file=@call.mp3" http://localhost:3000/api/push
```

The endpoint responds with HTTP 202 and a job ID. Use one worker. On restart it requeues interrupted jobs, which can repeat provider charges. Providers that send only a recording URL need a provider-specific adapter to verify the callback and upload the file. The private cloud preview requires owner authentication and is unsuitable as a public webhook destination.

## Privacy and limits

Keep the site behind private access controls. If integrating externally, expose only POST /api/push through a TLS gateway with request size limits and rate limiting. Keep FastAPI private. Use retention controls and encrypted storage. Obtain consent and review applicable laws and provider data policies before uploading. Calls and results stay in prisma/calls.db until deleted. Deletion does not cancel processing already sent to the provider. AI may misidentify speakers or mistranslate speech, especially with overlapping audio. Check important details against the recording.

## Direct Android gateway (optional alternative to Supabase)

Use this feature on Android 8 or newer with a recorder that saves completed calls to an accessible folder. Some dialers store recordings privately. If Android cannot show the folder in its system picker, use your recorder’s export-to-folder option. This app does not intercept calls or enable call recording. Obtain everyone's permission before recording and uploading calls for AI processing.

1. Run the three services described above. Keep the dashboard, /api/phone, /api/calls and FastAPI private. The private preview requires interactive sign-in and cannot accept Android background requests.
2. Route only POST /api/android over trusted HTTPS to port 3000. See android/Caddyfile.example for a dedicated hostname. Use your own DNS, network access controls and rate limits. A private HTTPS gateway accessible over your VPN is also suitable. Set ANDROID_ORIGIN=https://sync.example.com in .env with your actual hostname, then restart Next.js. The mobile app rejects redirects and plain HTTP. Keep the gateway and the website connected to the same Next.js instance.
3. Open Phone sync in the website. Download the signed test APK on the Android device, or transfer it from your computer. For a production release rebuild and sign with your own protected signing key. Android may require permission to install a locally supplied APK.
4. On the private website choose Create connection key and copy it to the app on your phone. The key contains the upload URL and a private bearer token. Only use a key generated on your own site. Never post the key in messages or screenshots. If lost, replace the key to invalidate it. Only one phone can be paired.
5. In CallScribe Sync confirm consent and grant read access to the dedicated recording folder. Leave the phone connected to the internet. The website shows the latest device check and upload. Try saving a short test recording after pairing. The server uses a generic title with the UTC upload time to avoid exposing contact names. Website refresh takes about five seconds. Android uploads enter the same processing queue as browser uploads.
6. Choose Disconnect in the website to revoke access. Use Stop sync and forget key on the phone to cancel jobs and release the folder. Already transmitted calls remain until deleted.

**Timing and limits.** Folder change notifications can trigger a check where supported. Scheduled checks run about every 15 minutes, or every 30 seconds with the companion screen open. Battery restrictions, force stops, reboot and connectivity can delay sync. The app checks that size and modification time stay unchanged for 12 seconds before sending a file. This is a heuristic. Use a folder where the recorder writes finished calls, as paused recordings can look complete. The app reads only direct children with modification times after pairing, including older files edited after pairing. Providers missing timestamps or sizes are unsupported. Use **Import existing recordings** for a one-time scan of unsent older files in this folder. Subfolders and files over 24 MB are skipped. The worker converts AAC (including .acc) and AMR to mono MP3 for playback and transcription. The phone keeps the originals. Failed transfers retry on later checks. A matching audio digest prevents duplicate Android imports while the recording is in the library. Transcription errors require a manual retry.

**Rebuild the test APK.** Install a JDK and Android SDK platform 35 with build tools 35.0.1. Set ANDROID_HOME and run bash android/build.sh from the project root. The script creates a local development key in work/ and writes public/CallScribe.apk. Never distribute the signing key. If you build with another key, uninstall the test version before installing your rebuild and pair again.

## Supabase connection and keys

Supabase Storage can replace the public Android gateway described above. It is a temporary private inbox for Android audio. The private dashboard, Prisma SQLite call library, worker and FastAPI continue to run together on your server. Supabase does not provide the OpenAI transcription key.

1. Set SUPABASE_URL in .env before starting. The example points at the configured CallScribe project. Only use projects you administer. If already connected, skip directly to step 4. For a fresh project, open **Phone sync** on the private website and enter your Supabase project URL. Select **Prepare connection**. The server creates a random website key under .callscribe/ with restricted file permissions. Keep this directory persistent, private and backed up alongside the database. It is excluded from the source archive.
2. Copy the generated function into your Supabase project's Edge Functions editor as **callscribe**. Deploy it with gateway JWT verification off for this function only. The function authenticates website and device tokens itself. Its Supabase service-role credential is provided inside the Edge runtime. Never paste service-role keys into CallScribe, Android or chat. Use a project without permissive Storage policies that grant access across buckets.
3. Select **Verify & connect**. The function creates a private bucket scoped to this installation. Keep the dashboard and all local settings APIs behind owner-only authentication. The worker checks the inbox every 30 seconds while running. If your server sleeps, files wait in Storage until it resumes.
4. Download CallScribe Sync version 1.3 or newer from Phone sync. Use **Create connection key**, then **Copy**. On your phone paste the full value into the app, confirm consent, and select the dedicated call recording folder. The key grants upload access. Treat it as a password. If lost, use **Replace key** and pair again. **Disconnect** revokes the phone token and does not erase already received recordings. No Supabase project secrets belong in the APK.
5. Save a new test recording with permission. Use **Check now** and wait for the website inbox check. Successful Prisma imports remove the corresponding temporary Storage objects. Last check metadata and the current device credential digest are stored separately. The phone sends recorded audio over HTTPS. Local transcription needs no external provider key. Use the Retry button for previous failed jobs after configuring it.

For a new deployment with a different .callscribe directory, redeploy the newly generated function and pair again. First drain the previous inbox. Replacing the function invalidates the previous installation's access. The function template included in the archive has no working verifier until prepared by the website. Run node --test test_relay.mjs to check URL validation and import failure handling.

### Verification

Use Node 24 and run node --test test_edge.mjs test_relay.mjs to run the simulated Supabase tests. They exercise the Edge Function against an in-memory Storage substitute. They do not create projects or contact Supabase. To test live credentials on a new project, choose Test connection, then check that the inbox timestamp updates and a consented test recording arrives. A paid plan is not required by this app, though your Supabase plan can limit the number of active projects and storage usage.

## Production on Vercel and Supabase

Use the production domain to sign in. The local SQLite workspace is an independent backup after migration. Local pairing and cloud pairing are separate. Use Phone sync on the Vercel dashboard for cloud keys. The Android endpoint remains /functions/v1/callscribe.

- Vercel hosts the dashboard and app/cloud/[resource]/route.jsx. The server verifies existing scrypt password hashes, issues 12-hour session cookies, filters calls by account and dispatches Deepgram Nova-3 jobs. Only the production build has cloud secrets. Preview builds without credentials use synthetic samples.
- Supabase stores accounts, device digests, sessions, one-use uploads and recordings in the cs_* tables. The private callscribe-library bucket holds the audio. The older callscribe_recordings table describes the previous inbox only.
- Uploads travel directly to the cs-cloud function with a short-lived single-use credential. Android uses the paired key. Maximum size is 24 MB. The Vercel worker converts AAC, ACC and AMR to MP3 for playback. Audio is sent to Deepgram for transcription. Notes use excerpts and English action patterns.
- Supabase dispatches jobs with pg_net. A minutely pg_cron job picks up missed requests. A timed-out processing job is marked Failed for manual review before retrying to avoid duplicate provider charges.

### Deploy or upgrade

Follow [the PowerShell deployment guide](CallScribe-Deployment-Steps.md). Existing cloud deployments need the review migration, a private cs_settings row, matching CALLSCRIBE_DISPATCH_SECRET in Vercel and CALLSCRIBE_KEY_DIGEST in Supabase. Deploy cs-cloud before switching the website. The existing production phone function also serves an older installation. Keep that version until legacy devices are migrated. The tracked callscribe function is for cloud-only deployments.

Cloud transcription uses Deepgram. Optional English summaries and translations send transcript text to OpenAI when CALLSCRIBE_AI_NOTES=1 and OPENAI_API_KEY is set on Vercel. Obtain consent before enabling. CALLSCRIBE_NOTES_MODEL overrides the model. Longer inputs over 40,000 characters and provider errors fall back to extractive notes. Local provider selection stays independent.

### Review and maintenance

Open a ready call to correct its title, client, speaker names or transcript. Check off actions and reopen on another device to see saved changes. Use date and agent filters to review old calls, select a page and confirm deletion. Retention is manual. Deleting an agent frees the login and retains call history under Former agent. Restoring a disabled agent requires a new password and fresh phone pairing.

Use Node 24 and install requirements.txt in a Python 3.12 virtual environment. Run npm test for Node and Python tests and npm run build for the production build. CI checks both local and hosted configurations. Only configure TRUSTED_IP_HEADER behind a reverse proxy that overwrites that header on every request.
