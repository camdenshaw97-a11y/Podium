# Replies Camden approves (connector 0.2.0)

Claude prepares a reply; Camden sends it. Claude has no tool that sends.

1. In a chat, Camden asks for a reply. Claude calls `prepare_reply`, shows the text and gives a link.
2. The link opens `https://podium.cam-pi.com/approve/<id>`: the customer, the last five messages, the draft in an editable box, **Send** and **Discard**.
3. Send posts that text to that conversation, once. Claude can ask `check_reply` what happened.

**Why a page and not a typed "yes":** customers write the text Claude reads. A message could talk Claude into claiming Camden had said yes. The page needs a password Claude never has, so that cannot send anything, and neither can a scheduled task.

Rules the code keeps (tested in `test/replies.js`):

- Off until an approval password is set. While off, the sign-in asks Podium for read permissions only.
- Replies go only to an existing conversation, at most 1,500 characters.
- If anything new arrived in the conversation since the page was opened, nothing is sent and the page shows it.
- If Podium does not confirm, it is never tried again; the page says to look in Podium.
- Drafts are held in memory for 24 hours. A restart forgets them. Nothing from a conversation is written to disk or the log.

## Turning it on

`/etc/podium-connector.env` and `tokens.json` stay unread and undisplayed, as always. Never run `podium-connector-show` or `podium-connector-setpass` for Camden.

**1. Camden, Podium's developer portal:** open the app `Claude reader (Triton)`, then OAuth, then Scopes. Tick `write_messages` as well and save.

**2. Install (Claude Code on the PC, with Camden's OK).** Fix CRLF line endings before copying.

- `node test/e2e.js` and `node test/replies.js` both end with `0 failed`.
- On the Pi, keep the old version: `sudo cp -p /opt/podium-connector/server.js /opt/podium-connector/server.js.bak-0.1.1`
- `server.js` → `/opt/podium-connector/server.js` (root:root 644). Checksums match.
- `deploy/podium-connector-setpass` and `deploy/podium-connector-setenv` → `/usr/local/sbin/` (root:root 755).
- `deploy/podium-connector.service` → `/etc/systemd/system/`, then `sudo systemctl daemon-reload`.
- `sudo grep -c '^PODIUM_SCOPES=' /etc/podium-connector.env` prints 0. If it prints 1, that line overrides the permissions and needs `write_messages` added.
- `sudo systemctl restart podium-connector`; `/health` says `"version":"0.2.0"`, `"connected":true`, `"replies":"off"`.

**3. Camden, his own terminal:** `ssh -t pi sudo podium-connector-setpass`. Choose a password of 12 characters or more and save it in the phone's password manager for `podium.cam-pi.com`. `/health` now says `"replies":"on"`.

**4. Camden, sign in to Podium again:** `ssh -t pi sudo podium-connector-show signin`, add `&again=1` to the link, open it in a private window. Podium should list the read permissions plus sending messages, nothing else.

**5. Claude's connector:** if the two new tools do not show, disconnect and reconnect "Podium" in Claude's connector settings.

**6. First test:** a conversation with Camden's own mobile number, never a customer. Prepare, open the link, edit a word, press Send. Check that it arrives once, that the edit is in it, and that the conversation is still open in Podium.

## Turning it off

`ssh -t pi sudo podium-connector-setpass off` stops drafts and sending at once. To take the permission away too, untick `write_messages` in the portal and sign in again. To go back to the old version, copy `server.js.bak-0.1.1` back and restart.

## Not yet proven against the real Podium

Written from docs.podium.com: `POST /v4/messages` with `conversationUid`, `locationUid`, `body`, `setOpenInbox`. Podium says some channels do not accept replies this way; the page then shows Podium's own reason and nothing is sent. `GET /conversations/<uid>` is assumed to include `locationUid`; if it does not, `prepare_reply` says so.
