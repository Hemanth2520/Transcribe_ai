# CallScribe deployment and run guide

## Deploy and run CallScribe

Follow these steps on a Windows computer to run CallScribe locally, then deploy your own copy to Vercel and Supabase. At the end, an agent can sign in, pair an Android phone and transcribe a recording with your computer turned off.

**Already using the existing deployment?** Open [the live dashboard](https://callscribe-transcribe-ai.vercel.app) and sign in. Go straight to step 8 for phone pairing or step 9 for routine releases. Steps 1–7 create a separate installation.

### Step 1   Prepare your computer and accounts

1. Install [Git for Windows](https://git-scm.com/download/win), [Node.js 24](https://nodejs.org/en/download) and [PowerShell 7](https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows). Open a new PowerShell 7 window after installation.
2. Sign in to [GitHub](https://github.com), [Vercel](https://vercel.com), [Supabase](https://supabase.com/dashboard) and [Deepgram](https://console.deepgram.com). Create a Deepgram API key and save it privately. Check the account has transcription credit.
3. Open [Hemanth2520/Transcribe_ai](https://github.com/Hemanth2520/Transcribe_ai). Create a fork or a repository copy under the account that will maintain this installation. Use that copy for Vercel so future pushes go to your own site.
4. In your copy, choose **Code → HTTPS**. Copy its clone URL. Run the following commands from the parent folder where you want a new directory called CallScribe-Deploy.

~~~powershell
git --version
node --version
npm.cmd --version
$repo = Read-Host "Paste your repository HTTPS URL"
git clone $repo CallScribe-Deploy
Set-Location CallScribe-Deploy
$root = (Get-Location).Path
git remote -v
~~~

**Check before continuing.** Node should report v24.x. The Git remote should point to your copy. Keep this PowerShell window open. If a command fails, resolve the error before moving to the next step.

**What you can skip.** Python, the local queue worker and speech model downloads are optional for the cloud deployment. Step 3 explains when you need them.

## Create the first administrator

### Step 2   Start a clean local workspace

The cloud login screen expects an existing account. Create that account locally first. You will copy it into the new Supabase project in step 7. CallScribe manages its own accounts, so adding a user through the Supabase Auth dashboard will not create this administrator.

**2.1   Install dependencies.** In the new checkout, run the following commands. Use the empty workspace you cloned in step 1. Do not copy another team's databases, .env or .callscribe directory into it.

~~~powershell
Set-Location $root
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npx.cmd prisma generate
npx.cmd prisma db push
Test-Path .\prisma\calls.db
~~~

The last command should print **True**. If Prisma asks to reset a populated database, stop and confirm that you are working in the intended new checkout.

**2.2   Launch the local website.**

~~~powershell
npm.cmd run dev -- --hostname 127.0.0.1
~~~

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) or use the port printed in the terminal. Wait for **Set up your workspace**. The first page load generates the private setup code.

**2.3   Create the account.** Open the CallScribe-Deploy folder in File Explorer. Open the .callscribe subfolder and read setup.txt. Alternatively, open a second PowerShell window in the project root and run this command.

~~~powershell
notepad.exe .\.callscribe\setup.txt
~~~

Paste the code into the local setup page. Enter the administrator's name, username or email and a password of at least 12 characters. Choose **Create administrator**. Store the login in a password manager.

**Check before continuing.** Sign out and sign back in. The **Agents** tab should be visible. Leave the call library empty for a clean deployment. Press Ctrl+C in the original terminal to stop the local website. Continue to step 4 if you only need the online version.

## Run the full application locally

### Step 3   Optional local transcription

Use this step to develop or test on your computer. The production website does not need these processes. Install [Python 3.12](https://www.python.org/downloads/) with the Windows launcher and make [FFmpeg](https://ffmpeg.org/download.html) available on PATH. Run the following from the project root.

~~~powershell
py -3.12 --version
ffmpeg -version
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
notepad.exe .env
~~~

For the simplest test, set TRANSCRIPTION_PROVIDER to deepgram and enter your own key after DEEPGRAM_API_KEY=. Save the file. Keep production cloud variables out of local development. For offline Whisper, use TRANSCRIPTION_PROVIDER=local and run `bash download-models.sh` in Bash with curl, tar and shasum installed.

### Open three terminals in the project root

**Terminal A — private speech service**

~~~powershell
.\.venv\Scripts\python.exe -m uvicorn api:app --host 127.0.0.1 --port 8100
~~~

**Terminal B — one recording worker**

~~~powershell
npm.cmd run worker
~~~

**Terminal C — website and local API**

~~~powershell
npm.cmd run dev -- --hostname 127.0.0.1
~~~

Sign in locally and upload public/demo0.mp3 if you want to test transcription. It is a synthetic sample. A provider request may incur a charge. Wait for Ready, play it and review the transcript. Remove the sample before migrating if you want an empty cloud library.

### Verify and stop

~~~powershell
node --test test_agents.mjs test_edge.mjs test_relay.mjs
.\.venv\Scripts\python.exe -m unittest
~~~

**Check before continuing.** The suite currently has four Node tests and five Python tests. Let active calls finish, then press Ctrl+C in each terminal. Return to the original PowerShell window.

## Create the two cloud projects

### Step 4   Reserve a production URL and database

**4.1   Import the GitHub repository into Vercel.**

1. Open [Vercel New Project](https://vercel.com/new). Select the correct team, authorize GitHub if prompted and import the repository copy from step 1.
2. Choose Next.js, keep the repository root and use the build command `npm run build`. Leave the output directory at its framework default. Confirm main is the production branch.
3. Deploy without adding cloud credentials yet. Open the stable production domain listed under the project's Domains settings. Copy the HTTPS origin without a path or trailing slash. Avoid the temporary URL for an individual build.

**Expected result.** The first deployment shows sample calls. This is the preview mode. Login becomes available after the production variables are set and the app is redeployed in step 7.

**4.2   Create a new Supabase project.**

1. Open [Supabase](https://supabase.com/dashboard), create a project, choose a region, and save the database password privately. Wait until the project is ready.
2. Copy the project reference from the dashboard URL after /project/. It is a 20-character identifier. Do not paste an API key or database password into the reference prompt.
3. In your original PowerShell terminal, run this block. The examples assume the standard Supabase domain.

~~~powershell
$site = (Read-Host "New Vercel production origin").TrimEnd('/')
$ref = (Read-Host "New Supabase project reference").Trim()
if ($ref -notmatch '^[a-z0-9]{20}$') { throw "Check project ref" }
if ($site -notmatch '^https://[a-zA-Z0-9.-]+$') { throw "Check origin" }
$env:SUPABASE_URL = "https://$ref.supabase.co"
$site
$env:SUPABASE_URL
~~~

**Check before continuing.** Confirm both addresses belong to the new installation. Save them in your deployment notes. Keep this window open through step 7. If you reopen PowerShell, return to the repository root, set `$root = (Get-Location).Path` and repeat the block above.

## Create the database and job queue

### Step 5   Apply the SQL files once

In the Supabase SQL Editor, run each file in supabase/migrations in filename order. For an existing installation, back up the database and bucket, then apply only pending migrations. The review upgrade is 20261220000000_review.sql. Dispatch pauses until you configure the settings row.

Generate a unique random 32-byte secret in a password manager. Use 64 hex characters. In Table Editor, insert or update the single row in public.cs_settings. Leave singleton true, set dispatch_url to your stable HTTPS origin followed by /cloud/process and put the generated value in dispatch_secret. Save the same value for step 7. Use separate settings and keys for staging.

The callback must be reachable from Supabase. The server checks the shared secret and one-use ticket. Verify deployment protection allows that route before sending recordings.

## Deploy the Supabase backend

### Step 6   Publish the two Edge Functions

**6.1   Create the server key once.** Run this at the repository root. It creates a random key in .callscribe/cloud.key and returns its SHA-256 digest to PowerShell. If a key already exists, the command stops to protect it.

~~~powershell
Set-Location $root
$digest = @'
const fs = require('node:fs')
const crypto = require('node:crypto')
const key = crypto.randomBytes(32).toString('hex')
fs.writeFileSync('.callscribe/cloud.key',key,{flag:'wx',mode:384})
console.log(crypto.createHash('sha256').update(key).digest('hex'))
'@ | node --input-type=commonjs
if ($digest -notmatch '^[a-f0-9]{64}$') { throw "Check the key file" }
~~~

**6.2   Configure the Edge Function secret.** In Supabase under Edge Functions → Secrets, add CALLSCRIBE_KEY_DIGEST. Copy the digest from step 6.1 with the command below. Clear your clipboard after pasting.

~~~powershell
$digest | Set-Clipboard
~~~

For upgrades, keep the existing server key. Compute its digest from the repository root with the following command instead of generating a key.

~~~powershell
node -e "const k=require('fs').readFileSync('.callscribe/cloud.key','utf8').trim();console.log(require('crypto').createHash('sha256').update(k).digest('hex'))" | Set-Clipboard
~~~

**6.3   Publish from the repository root.** The tracked callscribe function handles cloud phone uploads. The cs-cloud function handles server requests and browser tickets. Both authenticate requests themselves. The old local relay lives in supabase/legacy. If your live phone function also serves a legacy installation, preserve that custom handler or move those devices to a separate project before replacing it. Skip the callscribe deployment on that installation until this is resolved.

~~~powershell
npx.cmd supabase login
npx.cmd supabase functions deploy cs-cloud --project-ref $ref --no-verify-jwt --use-api
npx.cmd supabase functions deploy callscribe --project-ref $ref --no-verify-jwt --use-api
Set-Location $root
~~~

**Check before continuing.** Both functions must appear active under Edge Functions. Keep the original private key for step 7. [Supabase deployment reference](https://supabase.com/docs/guides/functions/deploy)

## Activate the production site

### Step 7   Copy the administrator and connect Vercel

**7.1   Confirm what you will transfer.** The migration copies all local users, password hashes, paired device hashes, audio and transcripts. Run it only from the new checkout or an approved, backed-up workspace. Make sure the original PowerShell session still has the correct URL from step 4.

~~~powershell
Set-Location $root
$env:SUPABASE_URL
Test-Path .\.callscribe\users.db
Test-Path .\.callscribe\cloud.key
Test-Path .\prisma\calls.db
~~~

All three file checks must be True. Confirm the printed project domain. If the variable is empty, repeat the PowerShell block in step 4 first.

~~~powershell
node cloud/migrate.mjs
~~~

Expect an account count and a verification message for each copied recording. In Supabase Table Editor, confirm your administrator exists in cs_users. Under Storage, verify the callscribe-library bucket is private. An empty call library is fine. This migration copies missing records once. Later local changes stay local.

**7.2   Configure the Vercel project.** Open Settings → Environment Variables. Add these four names exactly. Select Production as the target for each.

- **CALLSCRIBE_SUPABASE_URL** — paste the HTTPS Supabase origin from step 4, with no trailing slash.
- **CALLSCRIBE_CLOUD_KEY** — mark sensitive. Paste the original 64-character key from .callscribe/cloud.key. The digest stored in Supabase is a different value.
- **CALLSCRIBE_DISPATCH_SECRET** — mark sensitive. Use the exact value from cs_settings in step 5.
- **DEEPGRAM_API_KEY** — mark sensitive. Paste a valid Deepgram key from your provider account.

To transfer the server key without displaying it in the terminal, use the first command below, paste it into Vercel, then run the second command to replace your clipboard contents.

~~~powershell
Set-Clipboard -Value (Get-Content .\.callscribe\cloud.key -Raw).Trim()
Set-Clipboard -Value 'Copied'
~~~

**7.3   Redeploy.** In Vercel, open Deployments, select the latest production build and choose Redeploy. Wait for Ready, reopen the stable URL and sign in with the account from step 2. Verify you see your own dashboard. Back up the key securely and keep credentials out of Git.

## Verify the deployment end to end

### Step 8   Test with synthetic audio

**8.1   Use the website with local services stopped.** Shut down any development server, FastAPI process and worker you started. Visit the production domain from step 4. Use the original administrator account, then open Agents and create a test agent with a separate password.

1. Sign in as the agent in a private browser window. The agent should see only their own calls.
2. Select public/demo0.mp3 from the project folder. Enter a label such as Deployment test. Choose Deepgram and click Upload & transcribe. This test uses provider credit.
3. Wait for Ready. Open View and check that the audio plays and the transcript has speaker turns. Sign in as the administrator and confirm the agent is credited for the call.
4. Sign out and reopen the dashboard. It should require login again. Remove the test recording if it is no longer needed.

**8.2   Pair one Android phone.** On the new domain, sign in as the intended agent. Open Phone sync, download the Android APK and install it. Choose Create connection key. Paste the complete private key into CallScribe Sync on the phone. If you moved to a different project, generate a fresh key for the new domain.

Select a dedicated folder and confirm everyone has agreed to the upload. Save a new, finished recording there. Tap Check now. For older files, use Import existing recordings once. This includes all eligible unsent files directly in that folder. A paired status alone does not confirm an upload.

**8.3   Confirm the result.** Check the phone's last upload, ownership in the dashboard, playback and speaker transcript. Try a short AAC or AMR sample to verify conversion. The limit is 24,000,000 bytes per file. Background checks may take around 15 minutes or longer on battery-restricted phones.

### How the online services work together

- **Vercel** serves the React interface, handles login and authorizes calls. Browser audio goes directly to Supabase using a short-lived upload ticket.
- **Supabase** accepts browser and phone audio, stores it privately and queues the recording in PostgreSQL. The dispatcher calls /cloud/process on Vercel.
- **Vercel and Deepgram** convert audio as needed, generate speaker transcripts and save results in cs_calls. The dashboard refreshes automatically.

**Completion check.** Once a phone upload reaches Ready with the computer off, the cloud workflow is independent of your local workspace.

## Run again and release updates

### Step 9   Use the correct workflow

**Daily use.** Open your production URL and sign in. No local commands are needed. Do not repeat database creation, key generation or migration for ordinary releases.

**Local development.** Open three terminals in the project folder and repeat step 3. For a dashboard-only session after setup, run `npm.cmd run dev -- --hostname 127.0.0.1`. A local login uses the local database.

**Website or Vercel backend update.** Review your changes first. The example below stages a change to the dashboard. Replace the filename with the actual files you reviewed. Stop the development server before building.

~~~powershell
git status --short
git diff
node --test test_agents.mjs test_edge.mjs test_relay.mjs
npm.cmd run build
git add app/page.jsx
git diff --cached
git commit -m "Update the calls dashboard"
git push origin main
~~~

For a protected main branch, push a feature branch and merge a reviewed pull request. Check the commit and Ready status in Vercel. Repeat the browser test from step 8. [Vercel GitHub deployment reference](https://vercel.com/docs/git/vercel-for-github)

**Supabase or Android update.** Git pushes do not run SQL migrations, publish Edge Functions or compile the APK. Apply new SQL changes separately. For function updates, preserve the correct phone handler and current key digest, redeploy only the changed functions. Rebuild and sign Android releases with the original signing key.

### If a check fails

- **Sample calls still appear** — confirm the production domain, CALLSCRIBE_SUPABASE_URL and CALLSCRIBE_CLOUD_KEY and a fresh Vercel deployment.
- **Login fails** — confirm the administrator exists in cs_users. Check the Supabase URL and server key digest. Repeated failures can trigger a ten-minute wait.
- **Phone paired but no upload** — check folder access, file size, the existing recordings option and the agent's connection key.
- **Queued for several minutes** — inspect the dispatch URL and secret in cs_settings, the cron job, Edge Function logs and Vercel /cloud/process logs. Check deployment protection if requests are rejected.
- **Failed transcript** — inspect the error, Deepgram quota and audio format. Retry only after correcting the cause. Reprocessing may incur a charge.

Keep a backup of PostgreSQL, private audio and protected credentials. Rolling back a Vercel build does not roll back Supabase.
