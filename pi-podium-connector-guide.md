# Podium connector on the Pi (for Claude Code)

Written Nov 27, 2026 in the planning chat. Read `CLAUDE.md` in this folder first; its rules apply. Runs from the Windows PC or the Mac.

**Do not start until Camden says Podium has approved his developer account.** He applied on Nov 27; Podium says the review takes a few days and ends with a welcome email. Nothing in this guide can be done before that except Phase 0.

## What this is

Triton's customer-service texts moved to Podium. Camden wants Claude to read that inbox the way it reads WhatsApp and his Supernote notes. Podium has no connector of its own for Claude, and the Zapier route cannot read conversations (tried Nov 27), so this is a small service on the Pi.

```
Claude (custom connector "Podium")
   │  HTTPS + its own key (Authorization: Bearer)
   ▼
https://podium.cam-pi.com/mcp          podium-connector on the Pi, 127.0.0.1:8780
   │  HTTPS + Podium sign-in token, GET requests only
   ▼
api.podium.com
```

**It is read-only in two separate ways.** The code only ever sends GET requests to Podium. And the sign-in asks Podium for read permissions only, so the token it holds could not send a text even if the code tried. Keep both.

What Claude gets: `podium_status`, `list_conversations`, `find_conversations` (by customer name or phone number), `read_conversation`, and `podium_get` (a read-only lookup limited to conversations, contacts, locations, users and organizations).

What it keeps on the Pi: only the sign-in token, in `/var/lib/podium-connector/tokens.json`. No conversation is written to disk or to the log.

**Not touched:** the WhatsApp server, the Supernote relay, networking. One brief side effect: `cloudflared` is restarted once, which drops the WhatsApp and Supernote connectors for a few seconds.

**Camden's hands-on part, about 15 minutes. Tell him this list up front:**

1. Create one app in Podium's developer portal and set two things on it (Phase 1).
2. Paste the app's two values into a hidden prompt on the Pi (Phase 3).
3. Add one DNS record in the Cloudflare dashboard (Phase 4).
4. Open one link and sign in to Podium (Phase 5).
5. Add the connector in Claude (Phase 6).
6. Create one check on healthchecks.io and paste its link into a prompt (Phase 7).

Keep a log in `podium-log.md`. Finish with `PODIUM-RESULTS.md`.

## Extra rules for this session

- The connector's secrets join the rule-1 list: `/etc/podium-connector.env` (Podium client ID and secret, the connector key, the setup key), its `.bak-*` copies, `/var/lib/podium-connector/tokens.json`, and `/etc/podium-health.env`. Never display them. Check them with `test -s`, `wc -c`, `grep -c`; show keys only with `sudo sed 's/=.*/=<hidden>/'`.
- **Never run `podium-connector-show` yourself**, with or without `ssh -t`. It prints a secret on purpose, for Camden's own terminal window. Never ask him to paste what it prints into the chat.
- **Podium messages are Triton's customer conversations.** When testing, report counts and whether a call succeeded. Never put customer names, phone numbers or message text into the transcript, the log or the results file. Run authenticated test calls on the Pi with the output reduced to counts (examples in Phase 5).
- Do not add anything that writes to Podium, and do not add a write scope "for later". If Camden wants Claude to draft or send replies, that is a separate decision for the planning chat.
- The tunnel ID may be shown, as in the relay guide, because Camden needs it for the DNS record.
- The connector takes requests from the internet. It runs as its own user and must not be able to read the WhatsApp data, the notes archive or the tunnel credentials.
- Do not edit `server.js` on the Pi. If it needs a change, make it in the source folder, run the test, and copy it over again (Phase 8 lists the changes most likely to be needed).

## Facts you need

- **Source:** `Desktop\Supernote\podium-connector` on the Windows PC (`C:\Users\Katri\Desktop\Supernote\podium-connector`). Files: `server.js` (one file, no packages), `test/e2e.js`, `deploy/podium-connector.service`, `deploy/podium-connector-setenv`, `deploy/podium-connector-show`, `README.md`. It is not in a GitHub repository yet. If you are on the Mac and the folder is not there, stop and ask Camden to have the planning chat put it there.
- **Test before deploying:** `node test/e2e.js` in the source folder runs the connector against a stand-in Podium and must end with `0 failed` (54 checks; run on the PC on Nov 27).
- **Node:** the Pi already has Node for the relay at `/opt/node/bin/node` (it is not on the shell's PATH, so plain `node` says "command not found"). The connector needs Node 22 or newer. Check `/opt/node/bin/node --version`. The unit file already points there.
- **Port 8780**, `127.0.0.1` only. Check nothing else uses it: `ss -ltn | grep 8780` should print nothing.
- **Settings it reads** (all written by the helper in Phase 3): `PODIUM_CLIENT_ID`, `PODIUM_CLIENT_SECRET`, `PODIUM_MCP_TOKEN`, `SETUP_KEY`, `PUBLIC_URL=https://podium.cam-pi.com`, `STATE_DIR=/var/lib/podium-connector`, `HOST`, `PORT`, `TIMEZONE`. It refuses to start if a required one is missing and says which.
- **Endpoints:** `GET /health` (open; `{ok, service, version, connected, signIn}` where `signIn` is `ok`, `needed` or `unknown`), `GET /oauth/start?key=<setup key>` and `GET /oauth/callback` (the one-time Podium sign-in), `POST /mcp` (needs `Authorization: Bearer <connector key>`). Everything else is 404.
- **Podium API, as documented on docs.podium.com on Nov 27:** sign-in page `https://api.podium.com/oauth/authorize`, token exchange `POST https://api.podium.com/oauth/token`, data under `https://api.podium.com/v4`. Access tokens last 10 hours and the connector renews them by itself. Lists come back as `{data: [...], metadata: {nextCursor}}`. Podium requires the return address to be HTTPS and to match the app's exactly.
- **Return address to register with Podium:** `https://podium.cam-pi.com/oauth/callback`
- **Read permissions to tick in Podium:** `read_messages`, `read_contacts`, `read_locations`, `read_users`, `read_organizations`. No `write_` permission.

## Phase 0. Preflight (can be done any time)

1. Run the preflight and public checks from `CLAUDE.md`. Record the results. Confirm the SSD answers (`ls /data`).
2. In the source folder: `node --check server.js` and `node test/e2e.js`. Record the pass count.
3. On the Pi: `/opt/node/bin/node --version`, and confirm port 8780 is free. (Checked Nov 27: the port is free and there is no `podium-connector` user yet.)

## Phase 1. The Podium app (Camden, about 5 minutes)

Give him these steps one at a time:

1. Sign in at `https://developer.podium.com` with the developer account from the welcome email.
2. **Dashboard → Create App.** Name it `Claude reader (Triton)`.
3. Open the app's **OAuth** section.
4. Under **Redirect URI**, add exactly: `https://podium.cam-pi.com/oauth/callback`
5. Under **Scopes**, tick only the five read permissions listed above. Save.
6. Leave the page open. The **Client ID** and **Client Secret** on it are needed in Phase 3. He must not paste them into any chat.

If the portal does not offer one of the five permissions, note which and carry on: `read_messages` and `read_locations` are the two that matter. Missing `read_users` only means staff show as ids instead of names. In that case set `PODIUM_SCOPES` (space-separated list of the ones that exist) by adding one line to the env file after Phase 3, with `sudo sh -c 'echo "PODIUM_SCOPES=..." >> /etc/podium-connector.env'`.

If Podium asks what the app is for: "internal tool; read-only access to our own inbox for an AI assistant; one user."

## Phase 2. Install the files

1. System user with no login: `sudo useradd --system --no-create-home --shell /usr/sbin/nologin podium-connector`
2. `sudo install -d -o root -g root -m 755 /opt/podium-connector`
3. Copy from the computer (`scp` to `/tmp` on the Pi, then `sudo install`):
   - `server.js` → `/opt/podium-connector/server.js` (root:root, 644)
   - `deploy/podium-connector.service` → `/etc/systemd/system/podium-connector.service` (root:root, 644)
   - `deploy/podium-connector-setenv` → `/usr/local/sbin/podium-connector-setenv` (root:root, 755)
   - `deploy/podium-connector-show` → `/usr/local/sbin/podium-connector-show` (root:root, 755)
   Files copied from Windows may carry CRLF line endings. Check each with `file` and fix with `sed -i 's/\r$//'` before installing; a script with CRLF fails with "bad interpreter".
4. `sha256sum` of `server.js` on the computer and on the Pi must match. Record it.
5. `systemd-analyze verify /etc/systemd/system/podium-connector.service` must be clean. The unit blocks `/opt/whatsapp-mcp`, `/data`, `/var/backups/whatsapp`, `/etc/cloudflared`, `/var/lib/nomad-relay` and `/opt/nomad-relay` (each with a `-` prefix, so a path that does not exist is skipped instead of stopping the service). If the service cannot look up `api.podium.com` once it is running, the `RestrictAddressFamilies=` line is the first thing to relax; say so in the results.
6. `sudo systemctl daemon-reload`. Do not start it yet.

## Phase 3. Secrets (Camden, 2 minutes)

Ask him to run this **in his own terminal window** and paste the Client ID, then the Client Secret, from the Podium page when asked. Nothing shows as he pastes.

```
ssh -t pi sudo podium-connector-setenv
```

The helper also makes the connector key and the setup key on the Pi (it keeps them if they already exist, so it is safe to run again). Then you check, without displaying anything:

- `sudo test -s /etc/podium-connector.env`; mode 640, owner root, group `podium-connector`.
- `sudo grep -c` for each of the nine variable names: 1 each.
- `sudo sed 's/=.*/=<hidden>/' /etc/podium-connector.env` shows nine lines.

Start it: `sudo systemctl enable --now podium-connector`. Check:

- `systemctl is-active podium-connector` → active.
- `curl -s -m 5 http://127.0.0.1:8780/health` → `"connected":false,"signIn":"needed"` (correct at this point).
- `ss -ltnp | grep 8780` → `127.0.0.1` only.
- `sudo -u podium-connector test -r /opt/whatsapp-mcp/store/messages.db` **fails**; the same for `/var/lib/nomad-relay/notes` and `/etc/cloudflared`.
- `curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8780/mcp` → 401.

## Phase 4. Public address

Same steps as Phase 4 of `pi-relay-guide.md`, with these values:

1. Back up `/etc/cloudflared/config.yml` beside itself with a date suffix. Add an ingress rule **above the catch-all**: hostname `podium.cam-pi.com` → `http://127.0.0.1:8780`. Leave the `wa` and `relay` rules exactly as they are. Validate (`ingress validate`), then test all three hostnames with `ingress rule`.
2. **DNS, by Camden:** in the Cloudflare dashboard for `cam-pi.com`, DNS → Records: type **CNAME**, name **podium**, target **`<tunnel ID>.cfargotunnel.com`**, **Proxied**. The existing `relay` record is the model.
3. Tell him WhatsApp and Supernote reading will blink for a few seconds, then `sudo systemctl restart cloudflared`.
4. Verify with the DoH form of `curl` from `CLAUDE.md`: `https://podium.cam-pi.com/health` → 200 with `"service":"podium-connector"`; `POST https://podium.cam-pi.com/mcp` without a key → 401; `https://podium.cam-pi.com/anything-else` → 404. Then the usual WhatsApp public checks (200, 404, 401) and `https://relay.cam-pi.com/health` → 200. If the WhatsApp or relay checks fail, restore the backed-up config, restart `cloudflared`, and stop.

## Phase 5. Sign in to Podium (Camden, 2 minutes)

1. Ask him to run, in his own terminal window:

   ```
   ssh -t pi sudo podium-connector-show signin
   ```

   It prints one link. He opens it in a **private browser window**, signs in to Podium with his Triton login, and approves. Podium's approval page lists what the app may do: it should list only reading. If it lists sending or editing anything, he closes the tab and you go back to Phase 1 step 5.
2. The browser should end on a page saying **"Podium is connected"**. The link is good for 10 minutes.
3. You check: `/health` now says `"connected":true`; `sudo test -s /var/lib/podium-connector/tokens.json`; the file is mode 600 and owned by `podium-connector`.
4. Prove it reads, **showing counts only**. Run on the Pi:

   ```
   sudo sh -c '. /etc/podium-connector.env; curl -s -m 30 -X POST http://127.0.0.1:8780/mcp \
     -H "Authorization: Bearer $PODIUM_MCP_TOKEN" -H "content-type: application/json" \
     -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"podium_status\",\"arguments\":{}}}"' \
     | python3 -c 'import sys,json; r=json.load(sys.stdin)["result"]; t=r["content"][0]["text"]; print("isError:", r.get("isError"), "| lines:", t.count("\n")+1, "| first line:", t.split("\n")[0])'
   ```

   Expect `isError: False` and a first line like "Podium is connected (read-only). 1 location:". Location names are not customer data and may be shown.

   Then the same call with `list_conversations` and arguments `{"limit":5}`, printing only `isError` and the number of lines that start with a hex id. Expect up to 5.

   Then check the field mapping without showing content. Fetch one page raw and print **only the key names**:

   ```
   ... "name":"list_conversations","arguments":{"limit":1,"raw":true} ...
     | python3 -c 'import sys,json; b=json.loads(json.load(sys.stdin)["result"]["content"][0]["text"]); d=(b.get("data") or [{}])[0]; print(sorted(b.keys()), sorted(d.keys()), sorted((d.get("channel") or {}).keys()))'
   ```

   Do the same for one conversation's messages (`read_conversation` with `raw: true`, taking the uid inside the same command so it is never printed; print the key names of the message and of `items[0]`). Record the key names in the results file. Compare them with the names the code expects (Phase 8).
5. Ask Camden for one customer name he knows is in Podium. On the Pi, run `find_conversations` with that name and print only the count of matches. He confirms the number is plausible.
6. Read the service log: `journalctl -u podium-connector --no-pager | tail -20`. It should hold a start line and nothing from Podium. Confirm no secret and no customer text.

## Phase 6. Add the connector in Claude (Camden, 3 minutes)

1. He runs, in his own terminal window: `ssh -t pi sudo podium-connector-show key`. It prints the connector address, the header name and the header value.
2. In Claude: add a custom connector the same way he added "SuperNote" and "Whatsapp". Name **Podium**; address `https://podium.cam-pi.com/mcp`; header `Authorization` with the value from step 1 (it starts with `Bearer `).
3. In a new chat he asks: "Use Podium: how many conversations were active today?" Then, with a customer he picks: "What was the last thing <customer> texted us?" He confirms the answer matches what he sees in Podium, including which messages were ours and which were the customer's.

If the direction is wrong (our messages shown as the customer's or the other way round), that is the first fix in Phase 8.

## Phase 7. Monitoring

1. Script `/usr/local/bin/podium-health.sh`, modelled on `/usr/local/bin/relay-health.sh` (read that first and keep its structure, its DoH public check and its state file approach), run every 5 minutes by `podium-health.timer` (first run 3 minutes after start):
   - Local `http://127.0.0.1:8780/health` and public `https://podium.cam-pi.com/health` both 200, **and** the local answer does not contain `"signIn":"needed"` → ping `HC_PODIUM_URL` from `/etc/podium-health.env`.
   - `"signIn":"needed"` → ping `HC_PODIUM_URL/fail` with the body `Podium sign-in needed`. Do not restart anything: a restart cannot fix it. The cure is Phase 5 with `&again=1` added to the link.
   - Local check fails on two runs in a row → `/fail` and `systemctl restart podium-connector`.
   - It must never touch `cloudflared`, networking, the relay or the WhatsApp server. Like `wa-health.sh`, skip the public check when the internet itself is unreachable. Missing env file: skip the ping silently.
2. Camden creates a healthchecks.io check **"pi-server Podium"**: period 5 minutes, grace 10 minutes, the same alert channels as "pi-server relay". He enters its ping URL himself at a one-line hidden prompt that writes `/etc/podium-health.env` (640 root:root). You verify with `test -s` and `grep -c '^HC_PODIUM_URL=https://hc-ping.com/'`.
3. Run the script once; ask him to confirm the check is green.
4. Test the restart path: stop the service, run the script twice, confirm it restarted and `/health` answers. Warn him he may get a down and an up alert.

## Phase 8. If the real Podium differs from the documentation

The code was written from Podium's reference pages and tested against a stand-in, not the real service. These are the places most likely to need a small change. Each is one function in `server.js`.

| What you see | Where | What the code expects now |
|---|---|---|
| Who sent a message is wrong or blank | `messageLine` | Outbound when any `items[].sourceType` contains "out"; if no item has a `sourceType`, outbound when `senderUid` is set. Customer name from `contactName`. |
| Message text missing | `messageLine` | Top-level `body`, else the `items[].body` joined. |
| Attachments not counted | `messageLine` | Items with `attachmentUrl` or `type` "attachment". Links are deliberately not shown. |
| Conversation lines missing name, number or status | `conversationLine` | `uid`, `lastItemAt`, `contactName`, `channel.type`, `channel.identifier`, `closed`, `assignedUserUid`, `locationUid`. |
| Staff or location shown as an id | `nameMap` | Lists `/users` and `/locations`; name from `displayName`, `name`, `firstName`+`lastName`, or `email`. |
| `find_conversations` misses someone | `find_conversations` in `callTool` | Matches the query against `contactName` and `channel.identifier` of conversations active in the last 60 days (digits only for phone numbers, 4 or more digits). |
| Sign-in page rejects the request | `handleOauthStart` | `client_id`, `redirect_uri`, `scope` (spaces as `%20`), `state`. If Podium says a `response_type` is required, add `response_type=code`. |
| Token exchange fails | `tokenRequest` | JSON body: `client_id`, `client_secret`, `grant_type`, and `code` + `redirect_uri` or `refresh_token`. |
| Every call returns 403 | Podium side | The signed-in Podium user lacks that permission in Podium, or the permission was not ticked on the app. |
| 429 answers | `podiumGet` | Passed straight back to Claude with Podium's wait time. `find_conversations` with a large `days` is the only heavy call (100 conversations per request). |

After any change: update the matching line in `test/e2e.js` if the stand-in should behave the same way, run the test, copy `server.js` to the Pi, `sudo systemctl restart podium-connector`, and re-run Phase 5 step 4. The sign-in survives a restart.

## Phase 9. Wrap up

1. Add the new files to the settings archive on the SSD (root-only, never displayed): the previous archive's list plus `/etc/podium-connector.env`, `/etc/podium-health.env`, `/var/lib/podium-connector/tokens.json`, the unit, the timer, the three scripts and `/opt/podium-connector/server.js`.
2. Add `/var/lib/podium-connector` to whatever the nightly backup copies, so a rebuilt Pi does not need a new sign-in. If that means editing a backup script, show Camden the one-line change first.
3. No reboot is needed. If Camden wants a reboot test, it is the same 40 seconds of downtime as always and needs his OK.
4. Update `CLAUDE.md` in this folder: add the connector to the list of services, its files to rule 1, and its three public checks (200, 401, 404) to the checks.
5. Write `PODIUM-RESULTS.md`, with no secrets and no customer data:
   - Node version; `server.js` checksum; the unit's hardening; listening address.
   - Which permissions the Podium app has; what Podium's approval page listed.
   - Public checks, and proof the WhatsApp and relay paths were unaffected.
   - Phase 5 results as counts, plus the key names Podium really returns.
   - Anything changed under Phase 8, as a description of the change.
   - Monitoring: check name, timer, restart test.
   - How to update later (copy `server.js`, restart the service) and how to sign in again (Phase 5 with `&again=1`).
   - How to turn it off: `sudo systemctl disable --now podium-connector`, remove the connector in Claude, and delete the app in Podium's developer portal (that cancels the token for good).
   - Surprises, and anything left undone.

## Definition of done

- `https://podium.cam-pi.com/health` answers from the internet with `"connected":true`, and `/mcp` refuses requests without the key.
- Claude answers a question about a Podium conversation, and Camden has checked one answer against Podium itself.
- Podium's approval page listed read permissions only.
- The connector runs as its own user and cannot read the WhatsApp store, the notes archive or the tunnel credentials.
- "pi-server Podium" is green on healthchecks.io.
- WhatsApp and Supernote reading are unaffected: all `CLAUDE.md` checks pass at the end.
- No customer text and no secret appears in the log, the transcript or the results file.
