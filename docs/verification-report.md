# Verification report: walkthrough as Sindhuja

- Run: 2026-12-31T14:52:54.114Z (93 s)
- Browser: Google Chrome 159.0.8154.113, headless, page loaded from `file://`
- Script: `node tests/browser/sindhuja-walkthrough.js` (clicks the real UI; codes are read from real phone pages)
- Result: **51 passed, 0 failed**


## 1. Setup and pairing

| | Check | Detail |
|---|---|---|
| ✅ | Account Sindhuja exists: active, approver, fingers #3 #4 | seeded by the Gate on first load |
| ✅ | Pairing string shown in the Account manager | BCPAIR1:sindhuja:EHUSM… |
| ✅ | Phone A paired as Sindhuja |  |
| ✅ | Phone B paired as Roshini (L3 approver) |  |
| ✅ | Phone self-test (26 test vectors) | PASS: all 26 test vectors match (the app runs the same vectors against BC.otp). |
| ✅ | Simulator: finger set to Sindhuja #3 |  |

## 2. Direct: create the sample vault

| | Check | Detail |
|---|---|---|
| ✅ | Trusted User (100%, -45 dBm): risk 3.5, Direct |  |
| ✅ | Sample vault sealed after a Direct grant (fingerprint only) |  |

## 3. L1: account TOTP

| | Check | Detail |
|---|---|---|
| ✅ | RSSI -60 dBm: risk 14, L1 |  |
| ✅ | L1 challenge: 3 tries, 120 s window | 2 min 00 s |
| ✅ | Roshini's code at Sindhuja's finger: rejected |  |
| ✅ | Sindhuja's own phone code: vault unlocked | code 858973 |
| ✅ | File browser lists 4 decrypted files |  |
| ✅ | Confidential App shows 3 records |  |
| ✅ | Text preview works |  |
| ✅ | Image preview works |  |
| ✅ | PDF preview works (blob URL) |  |
| ✅ | Confidential App: "Sindhuja's note" added, vault re-sealed |  |
| ✅ | Tamper test: flipped byte detected, TAMPER_DETECTED logged | 20:23:04  TAMPER DETECTED: byte 184561 (ciphertext): Integrity check failed: vault was modified20:23:04  Tamper test: fl |
| ✅ | Download .biovault: file starts with magic BCVAULT1 | 270608 bytes |
| ✅ | Downloaded file contains no plaintext names or records |  |
| ✅ | Lock now: file list and app data removed from the page |  |
| ✅ | No confidential text left in the DOM |  |
| ✅ | Re-using the same L1 code: rejected (replay protection) |  |

## 4. Refresh, reload the downloaded vault, reopen

| | Check | Detail |
|---|---|---|
| ✅ | After page refresh: downloaded .biovault loaded from disk |  |
| ✅ | Reopened with a fresh L1 code (Gate state survived the refresh) |  |
| ✅ | "Sindhuja's note" is still inside the reopened vault |  |

## 5. L2: challenge-bound OTP

| | Check | Detail |
|---|---|---|
| ✅ | Match 85%, RSSI -75 dBm: L2 | risk 32 |
| ✅ | L2 challenge: 8-digit request number, 2 tries, 60 s |  |
| ✅ | Response made for a different request number: rejected |  |
| ✅ | Response for the shown request number: unlocked | request 24727176 |

## 6. L3: dual control (Sindhuja + Roshini)

| | Check | Detail |
|---|---|---|
| ✅ | Spoof / Anomaly (45%, no hotspot, 2 failures): risk 72.5, L3 |  |
| ✅ | L3 challenge: 1 try, 45 s |  |
| ✅ | Owner Sindhuja + approver Roshini: unlocked |  |
| ✅ | L3 with non-approver Aradhanaa: rejected, ALERT |  |
| ✅ | Sindhuja locked for 10 minutes | 599 s |
| ✅ | Lockout and countdown survive a page refresh | 597 s left |
| ✅ | Access attempt while locked: Gate answers lockout | retry in 598 s |
| ✅ | Admin unlock (simulation, audited) clears the lockout |  |

## 7. Enroll a new account

| | Check | Detail |
|---|---|---|
| ✅ | Enrolled "Sindhuja Demo": new 256-bit secret, fingers #7 #8, pairing string shown | sindhujademo |
| ✅ | Finger #7 with the original Sindhuja's code: rejected (codes are per account) |  |
| ✅ | Finger #7 with its own phone C code: unlocked |  |
| ✅ | Revoked "Sindhuja Demo": denied before any challenge |  |

## 8. Hard denials

| | Check | Detail |
|---|---|---|
| ✅ | Wrong Finger (30%): denied, no OTP offered |  |
| ✅ | Unknown finger: denied before any challenge |  |

## 9. Audit log

| | Check | Detail |
|---|---|---|
| ✅ | Hash chain verifies | 45 entries in indexeddb |
| ✅ | Summary counts grants at every level | {"DIRECT":1,"L1":3,"L2":1,"L3":1} |
| ✅ | Edited CSV row re-imported: chain broken at entry #5 | Chain BROKEN at #5 |
| ✅ | Original export re-imported: chain verifies again |  |

## 10. In-app self-tests

| | Check | Detail |
|---|---|---|
| ✅ | Settings → Run full self-tests | 23 passed, 0 failed |

## 11. Health

| | Check | Detail |
|---|---|---|
| ✅ | No uncaught JavaScript errors in the app or the three phones |  |

## Screenshots

Saved in `docs/screenshots/`:

- `00-overview.png`
- `01-sindhuja-pairing.png`
- `02-phone-L1.png`
- `03-risk-direct.png`
- `04-L1-challenge.png`
- `05-vault-unlocked.png`
- `06-confidential-app.png`
- `07-phone-L2.png`
- `08-L2-challenge.png`
- `09-L3-challenge.png`
- `10-accounts-locked.png`
- `11-enroll.png`
- `12-audit-ok.png`
- `13-audit-broken.png`
- `14-self-tests.png`
