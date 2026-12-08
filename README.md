# Podium connector

Lets Claude read Triton's Podium inbox (customer text conversations). Read-only: it only sends GET requests to Podium and signs in with read permissions only.

Not deployed yet. It goes on the Pi the day Podium approves the developer account. The steps are in `pi-podium-connector-guide.md` (also in the "Raspberry Pi" project in Claude).

| File | What it is |
|---|---|
| `server.js` | The whole service. One file, no packages, Node 22 or newer. |
| `test/e2e.js` | Runs the service against a stand-in Podium. `node test/e2e.js` must end with `0 failed`. |
| `deploy/podium-connector.service` | systemd unit for the Pi (own user, locked down, port 8780). |
| `deploy/podium-connector-setenv` | Camden runs it to enter the Podium app's two values at a hidden prompt. Contains no secrets. |
| `deploy/podium-connector-show` | Camden runs it to see the sign-in link or the connector key on his own screen. |
| `pi-podium-connector-guide.md` | The build guide. |

Written Nov 27, 2026 from Podium's reference pages. It has not talked to the real Podium yet; Phase 8 of the guide lists what may need adjusting on the first day.

No secrets belong in this folder.
