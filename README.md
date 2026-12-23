# Podium connector

Lets Claude read Triton's Podium inbox (customer text conversations) and prepare replies. Claude cannot send: Camden presses Send on a password-protected page. See `REPLIES.md`.

Runs on the Pi at `podium.cam-pi.com`. Version 0.1.1 (read-only) has been live since Nov 30, 2026.

| File | What it is |
|---|---|
| `server.js` | The whole service. One file, no packages, Node 22 or newer. |
| `test/e2e.js`, `test/replies.js` | Run the service against a stand-in Podium. Both must end with `0 failed`. |
| `deploy/podium-connector.service` | systemd unit for the Pi (own user, locked down, port 8780). |
| `deploy/podium-connector-setenv` | Camden runs it to enter the Podium app's two values at a hidden prompt. |
| `deploy/podium-connector-setpass` | Camden runs it to set the approval password, or with `off` to turn replies off. |
| `deploy/podium-connector-show` | Camden runs it to see the sign-in link or the connector key on his own screen. |
| `REPLIES.md` | How replies work and how to turn them on. |
| `pi-podium-connector-guide.md` | The original build guide for the read-only version. |

No secrets belong in this folder.
