# Bio-Crypt Vault

**Risk-adaptive fingerprint + phone-OTP protection for confidential files.** This is the
software-only phase: the browser app and the phone page work fully, and the fingerprint sensor and
Wi-Fi proximity are simulated.

```
Fingerprint → Risk → Level → Account OTP → Key Gate → AES-GCM decrypt → Audit
```

Files are sealed into one encrypted `.biovault` file. To open it, the system scores the risk of the
attempt (fingerprint match, how close your phone hotspot is, recent failures) and asks for exactly as
much proof as that risk needs:

| Risk | Level | What you do | Tries | Time |
|---|---|---|---|---|
| 0–5 | **Direct** | Nothing more: fingerprint only | – | – |
| 6–30 | **L1** | Type the 6-digit code shown on your phone | 3 | 120 s |
| 31–70 | **L2** | Type the lock's 8-digit request number into your phone, then type the phone's answer | 2 | 60 s |
| 71–100 | **L3** | Same as L2, **plus** a second person (an approver) answers on their phone | 1 | 45 s |

Below 40 % match, or with an unknown or revoked finger, access is denied outright. Repeated failures
lock the account.

> 📄 More documents: [Business Requirements Document](docs/BRD.md) ·
> [Verification report](docs/verification-report.md) ·
> [Hardware integration guide](docs/hardware-integration.md)

![Overview](docs/screenshots/00-overview.png)

---

## Contents

1. [Requirements](#1-requirements)
2. [Quick start (2 minutes)](#2-quick-start-2-minutes)
3. [First run: pair Sindhuja's phone](#3-first-run-pair-sindhujas-phone)
4. [Full walkthrough: every level as Sindhuja](#4-full-walkthrough-every-level-as-sindhuja)
5. [Using each panel](#5-using-each-panel)
6. [Running the tests](#6-running-the-tests)
7. [Troubleshooting](#7-troubleshooting)
8. [Project structure](#8-project-structure)
9. [How it works (technical)](#9-how-it-works-technical)
10. [Design decisions](#10-design-decisions)
11. [Honest limitations](#11-honest-limitations)
12. [Hardware phase](#12-hardware-phase)

---

## 1. Requirements

| To… | You need |
|---|---|
| Run the app | **Google Chrome or Microsoft Edge** (current version). Nothing to install, no internet, no server. |
| Run the command-line tests (optional) | **Node.js 22 or newer** (`node --version`) |
| Run the automated browser tests (optional) | Node.js 22+ and Chrome. On Windows/Linux set the `CHROME` environment variable to the Chrome executable. |

There are no libraries, no `npm install` and no build step. The project is plain HTML, CSS and
JavaScript.

## 2. Quick start (2 minutes)

1. Open the project folder and **double-click `index.html`** (or drag it into Chrome or Edge).
2. In the top-right corner click **A** and **B** to open two phone pages in new tabs.
   Each one is a separate "phone".
3. You will see three demo accounts in the **Account Manager** (panel 6). They are created
   automatically the first time the app opens:

   | Account | Simulated fingerprints | Can approve L3 |
   |---|---|---|
   | Roshini | #1, #2 | yes |
   | **Sindhuja** | **#3, #4** | yes |
   | Aradhanaa | #5, #6 | no |

4. Follow section 3 to pair a phone, then section 4 to try every level.

> The account data is kept in this browser. If you open the app in another browser or profile, it
> creates fresh demo accounts with new secrets, and you need to pair the phones again.

## 3. First run: pair Sindhuja's phone

Pairing gives a phone the account's secret, so it can compute that account's codes offline.

1. In **Account Manager**, on the **Sindhuja** row, click **Show pairing string**.
   A window shows a string like `BCPAIR1:sindhuja:HTKZU…`. Click **Copy pairing string**.

   ![Pairing string](docs/screenshots/01-sindhuja-pairing.png)

2. Go to the **phone A** tab, paste the string into **Pair once**, and click **Pair this phone**.
   The phone now says `sindhuja · paired …` and shows a 6-digit code that changes every 30 seconds.

   <img src="docs/screenshots/02-phone-L1.png" width="320" alt="Phone L1">

3. For level L3 you also need an approver. Do the same for **Roshini** into **phone B**.
4. Optional: on a phone page click **Run self-test**. It should say
   `PASS: all 26 test vectors match`.

> On real hardware the pairing string is shown only once. The simulation lets you show it again
> after a warning, and logs every display.

## 4. Full walkthrough: every level as Sindhuja

In **Input Simulator** (panel 1), set **Finger** to **Sindhuja · finger #3**. Keep the **Risk** panel
(2) in view: it previews the score and level live as you move the sliders.

### Step 1: Create a vault (Direct)

1. Click the scenario **Trusted User** (100 % match, −45 dBm). Risk shows **3.5 → Direct**.
2. In **Vault** (panel 4) click **Create sample vault**. Creating a vault also needs a grant: Direct
   means no code is required. A sample vault with a note, an image, a PDF report and the
   Confidential App data is sealed, and the vault is **locked**.

### Step 2: Open it at L1 (code from your own phone)

1. Move the **Hotspot RSSI** slider to **−60 dBm**. Risk becomes **14 → L1**.
2. Click **Run access attempt**. Panel 3 shows an **L1** challenge: 3 tries, 2 minutes.
3. Type the code from **phone A** (Sindhuja) and click **Verify**.
4. The vault opens: the file list appears, and **Confidential App** (panel 5) shows the records.
   - Try typing **phone B's** code instead (Roshini's). The Gate rejects it, because codes belong to
     one account.
   - Try reusing a code you already used. It is rejected as a replay.

![L1 challenge](docs/screenshots/04-L1-challenge.png)

### Step 3: Look around while it is unlocked

- **Preview** the note, the image and the PDF. **Export** saves one file to disk; this is the only
  thing that ever writes decrypted data to disk.
- In **Confidential App** add a record (e.g. "Sindhuja's note") and click **Save & re-seal vault**.
- Click **Tamper test**. The app flips one random byte of a copy of the vault and tries to open it.
  The integrity check catches the change and `TAMPER_DETECTED` is logged.
- Click **Download .biovault** to keep the vault file.
- Click **Lock now**. All decrypted data is removed from the page. The vault also locks by itself
  after 5 minutes without activity.

![Unlocked vault](docs/screenshots/05-vault-unlocked.png)

### Step 4: Reopen later

Refresh the page (or close and reopen the browser). Click **Load .biovault**, choose the downloaded
file and run an access attempt again. Your records are still inside.

### Step 5: L2 (answer a request number)

1. Set **Match score** to **85 %** and **RSSI** to **−75 dBm**. Risk is **32 → L2**.
2. **Run access attempt.** The lock shows an 8-digit **request number**.
3. On phone A open the **L2 · Request** tab and type the request number. The phone shows a
   6-digit response.
4. Type the response into the lock and click **Verify**. A response made for any other request
   number, or an L1 code, is rejected. So codes cannot be collected in advance.

<img src="docs/screenshots/07-phone-L2.png" width="320" alt="Phone L2">

### Step 6: L3 (two people)

1. Click **Spoof / Anomaly** (45 %, hotspot not found; it records 2 failures). Risk is **72.5 → L3**.
2. **Run access attempt.** The lock shows a request number. You have **one try**.
3. **Phone A (Sindhuja):** L3 tab, **Owner** role, type the request number, then enter the result
   as the **Owner code**.
4. Choose **Roshini** as the approver. **Phone B (Roshini):** L3 tab, **Approver** role, type the
   request number, then enter the result as the **Approver code**.
5. Click **Verify**. The vault opens.

If the approver is wrong (Sindhuja approving herself, Aradhanaa who is not an approver, or a wrong
code), the Gate raises an **ALERT** and locks Sindhuja for **10 minutes**. Refreshing the page does
not clear the lock. During a demo you can clear it with **Admin unlock** in the Account Manager;
that action is logged.

![L3 challenge](docs/screenshots/09-L3-challenge.png)

### Step 7: Check the audit log

In **Audit Log** (panel 7) click **Verify chain**. It says "Chain verified". Then:
**Export CSV** → change any value in a row with a text editor → **Import** the edited file →
**Verify chain**. It now reports **"Chain BROKEN at #n"**, naming the edited entry. Re-import the
original export to restore it.

## 5. Using each panel

| Panel | What it is for |
|---|---|
| **Header** | `SIMULATION` badge, audit chain status, links to phones A/B/C |
| **1 Input Simulator** | Choose the finger (account or "Unknown finger"), match %, hotspot RSSI or "not found". **Inject failed attempt** records a failure in the Gate. **Reset** restores defaults. Four one-click scenarios. |
| **2 Risk** | Live gauge, breakdown (biometric/proximity/history), reasons, level table, lockout countdown and the Gate's last real decision. It only previews; the Gate decides. |
| **3 Authentication** | Appears when the Gate asks for codes: level, request number, tries left, countdown, code boxes (and the approver choice for L3). |
| **4 Vault** | **Seal:** choose files or a folder (or the sample), optional passphrase, optional minimum level ("vault floor"), then **Authenticate and seal**. **Open:** load a `.biovault`, enter the passphrase if one was set, **Run access attempt**. When unlocked: preview, export, **Tamper test**, **Lock now**. |
| **5 Confidential App** | Records stored encrypted inside the vault. Empty while locked. Add/delete records, then **Save & re-seal**. |
| **6 Account Manager** | Accounts, fingerprints, approver flag, status and lock countdown. **Show pairing string**, **Revoke**/**Re-activate**, **Admin unlock**, **Enroll** a new account (gets new fingerprint IDs and a new secret). |
| **7 Audit Log** | Summary counts, last 10 events (or all), **Verify chain**, **Export CSV/JSON**, **Import**, **Clear**. |
| **8 Settings and Self-tests** | Change every threshold (weights, bands, tries, windows, lockouts, PBKDF2 iterations, auto-lock). **Factory reset Gate** creates new secrets; old vaults then become unopenable. **Run self-tests** runs the built-in test suite. |

**Vault floor:** when sealing you can choose "Never below L2" (for example). That vault then
always needs at least L2, even for a trusted user.

**Passphrase:** optional. If set when sealing, it must be typed when opening. A wrong passphrase
gives "Wrong key material or header modified".

**Enrolling a new person:** type a name in Account Manager → **Enroll**. Copy the pairing string into
a free phone slot (e.g. **C**). In the simulator, choose the new account's finger (e.g. #7).

## 6. Running the tests

| Command | What it runs | Last result |
|---|---|---|
| In the app: **Settings → Run self-tests** | 22 core tests (quick) | 22/22 |
| In the app: **Run full** | All 23, incl. 101 header-byte flips and a 50 MB file | 23/23 |
| `node tests/run-node.js` | The same suite in Node | 23/23 |
| `node tests/browser/selftest-chrome.js` | The same suite in headless Chrome from `file://` | 23/23 |
| `node tests/browser/e2e-chrome.js` | 34 end-to-end UI checks with real phone pages | 34/34 |
| `node tests/browser/sindhuja-walkthrough.js` | Full walkthrough as Sindhuja (51 checks); rewrites `docs/verification-report.md` and `docs/screenshots/` | 51/51 |

Run the commands from the project folder. The browser tests start a private headless Chrome with a
throwaway profile, so they never touch your own browser data.

What the suite proves (spec acceptance tests): exact risk table; correct mechanism/tries/window per
level; own code opens L1; another account's code fails; replayed code fails; L2 code for another
request fails; L1 code at L2 fails; L3 wrong approver / approver = owner / non-approver all fail with
ALERT and 10-minute lockout; late codes after expiry fail; lockout survives refresh; revoked account
denied before any challenge; old release blobs unusable; every single flipped vault byte detected;
edited audit row detected; phone and app produce identical codes; 50 MB seals and opens without
freezing the page.

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| L1 code is rejected as "Wrong code" | Make sure the phone is paired with the **same account** as the selected finger. Check the computer and phone clocks (they must agree within about 30 s). |
| "Code already used (replay rejected)" | Each L1 code works once. Wait for the next code (ring restarts). |
| "Account … is locked out" | Wait for the countdown, or click **Admin unlock** in the Account Manager (simulation only). |
| L3 never appears | L3 needs risk above 70, which with default settings requires recent failures. Use the **Spoof / Anomaly** scenario. |
| "Wrong key material or header modified" | Wrong passphrase, the file was edited, or the Gate was factory-reset (or the file was sealed in another browser, which has different secrets). |
| "Integrity check failed: vault was modified" | The encrypted contents were changed. The file cannot be trusted. |
| Phone shows an old code after switching tabs | It refreshes as soon as the tab is visible; otherwise switch modes once. |
| Two phone tabs show the same account | Each slot (A/B/C/D) stores its own pairing. Check the slot selector at the top of the phone page. |
| "Choose folder" opens a file picker instead | Your browser blocks the folder API on `file://`; the fallback picker still selects a whole folder. |
| Everything is broken, start over | Settings → **Factory reset Gate** (new secrets; old vaults unopenable), Audit → **Clear**. Or clear the site data for `file://` in the browser. |

## 8. Project structure

```
index.html                    main app
phone.html                    phone authenticator page
css/app.css, css/phone.css    dark teal-on-navy theme
js/config.js                  all tunable numbers (Settings panel edits overrides)
js/core/util.js               hex/Base32, constant-time compare, canonical JSON
js/core/otp.js                HMAC-SHA-256 OTP with L1/L2/L3 domain labels
js/core/risk-engine.js        pure risk function
js/core/release.js            key-release format (Gate wraps, app unwraps)
js/core/gate.js               the Gate: accounts, sessions, tries, lockouts, gate secret
js/core/vault.js              .biovault seal / unseal
js/core/audit.js              IndexedDB hash-chained audit log
js/providers/                 simulated-provider.js (active), webserial-provider.js (stub)
js/auth/access-flow.js        reading → Gate.start → challenge → Gate.verify → unwrap
js/ui/                        one file per panel + main.js wiring
js/phone/phone.js             phone logic, independent OTP implementation
tests/test-vectors.js         OTP test vectors (generated with Node's own crypto)
tests/self-tests.js           shared test suite (app, Node, Chrome)
tests/run-node.js             Node runner
tests/browser/                headless-Chrome runners and the Sindhuja walkthrough
docs/BRD.md                   business requirements
docs/verification-report.md   latest walkthrough results
docs/screenshots/             screenshots from the walkthrough
docs/hardware-integration.md  plan for the ESP32 phase
```

Separation rule: **the UI never decides.** It collects inputs and displays the Gate's answers. The
vault knows nothing about risk or OTP; it only needs the key the Gate releases after a valid grant.

## 9. How it works (technical)

**Risk**

```
biometric = 50 × (1 − match/100)
proximity = 35 × clamp((−40 − rssi)/50, 0, 1)   (no hotspot → 35)
history   = min(15, 5 × recent failures)
```

**OTP:** `code = Truncate(HMAC-SHA-256(accountSecret, message)) mod 10⁶`, with the message by level:

| Level | Message |
|---|---|
| L1 | `"BC\|L1\|"` + 8-byte time step (30 s) |
| L2 | `"BC\|L2\|"` + request number |
| L3 | `"BC\|L3O\|"` (owner) or `"BC\|L3A\|"` (approver) + request number |

The labels make a code from one level useless at another.

**Key release:** the Gate holds a random 256-bit gate secret. After a grant it releases a key bound
to the vault's floor, wrapped with AES-256-GCM under
`HKDF-SHA-256(typed codes, session nonce, "bc|sid|level|account|approver")`. The app can unwrap it
only with the codes the user actually typed, in the same session.

**Vault (`.biovault`):**

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | magic `BCVAULT1` |
| 8 | 1 | version (low 4 bits = 1) and vault floor (high 4 bits) |
| 9 | 4 | PBKDF2 iterations (≥ 600,000) |
| 13 | 16 | salt |
| 29 | 12 | wrap IV |
| 41 | 48 | wrapped VMK |
| 89 | 12 | data IV |
| 101 | … | AES-256-GCM ciphertext + tag of (manifest + files) |

- KEK = PBKDF2-SHA-256(released key ‖ passphrase). It wraps the random VMK, which encrypts the files.
- The header is authenticated, and file names are inside the encrypted part.

**Audit:** every entry is hashed with the previous hash (`SHA-256(prev + canonicalJSON(entry))`), so
changing, deleting or reordering an entry breaks verification from that point on.

## 10. Design decisions

1. **Lockout starts at the 3rd consecutive failure** (30 s, 60 s, 120 s … max 1 h). Otherwise the
   "2 failures" Spoof scenario could never reach L3. A wrong code that still leaves tries is only a
   retry; a used-up, expired or abandoned challenge is a failure.
2. **L3 needs history.** With 0 failures the highest possible risk is 65 (L2). With default weights,
   L3 appears only after recent failures, or with a vault floor of L3.
3. **Vault floor** is stored in the top 4 bits of the version byte, so the specified layout keeps
   every offset. It is covered by the header authentication.
4. **The floor is enforced by the key itself.** The Gate releases a key derived for that floor, so
   editing the header to lower the floor makes opening fail.
5. **Creating a vault needs a grant too**, because the vault key depends on the gate secret.
6. **Audit statuses** beyond the spec: CHALLENGE, RETRY, UNSEAL, ADMIN.
7. **Pairing strings** look like `BCPAIR1:<account>:<Base32>`. Phones also accept plain hex or Base32.

## 11. Honest limitations

- **Simulated Gate state is readable by anyone with access to the browser profile.** That includes
  the gate secret, the account secrets and the lockout counters in `localStorage`. The ESP32 phase
  fixes this by keeping them in the device.
- **L2 and L3 stop pre-collected and replayed codes, but cannot stop a victim who answers a live
  challenge** for an attacker.
- **A spoofed hotspot can only lower the risk level, never grant access.** Every level above Direct
  still needs the account's OTP. Turn Direct off in Settings if fingerprint + proximity alone is too
  weak for you.
- 6-digit codes are low-entropy. Someone who captures a release blob could brute-force it offline.
  In the browser the blob never leaves the page; on hardware, keep the serial link local.
- JavaScript cannot wipe strings or `Blob` copies. Key and plaintext buffers are zeroed and preview
  URLs revoked on lock, but some copies wait for garbage collection.
- The audit log is tamper-*evident*, not tamper-proof: someone who rewrites the whole log can
  recompute it. Anchoring the head hash on the device closes that gap.
- Simulated fingerprint inputs are trusted; liveness detection comes from the real sensor.

## 12. Hardware phase

Replace `simulated-provider.js` with `webserial-provider.js` (the ESP32 sends JSON lines with
fingerprint ID, confidence and hotspot RSSI). Then re-implement the Gate on the ESP32 with the same
`start`/`verify` messages, so the secrets live in device flash instead of the browser. Details are in
[docs/hardware-integration.md](docs/hardware-integration.md).
# IDP
