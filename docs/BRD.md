# Business Requirements Document (BRD)
## Bio-Crypt Vault: risk-adaptive biometric + OTP protection for confidential files

| Item | Value |
|---|---|
| Document | Business Requirements Document |
| Product | Bio-Crypt Vault |
| Phase covered | Phase 1: software-only simulation (browser app + phone page) |
| Next phase | Phase 2: hardware (ESP32-S2, R307S fingerprint sensor, phone-hotspot RSSI) |
| Version | 1.0 |
| Date | 31 December 2026 |
| Status | Phase 1 built and verified (see section 14) |

---

## 1. Executive summary

Bio-Crypt Vault protects a folder of confidential files, and a small "Confidential App", by sealing
them into one encrypted `.biovault` file. The file opens only after a decision that combines three
factors:

1. **Who you are:** a fingerprint match.
2. **Where you are:** how strongly the user's own phone hotspot is received (proximity).
3. **What you have:** a one-time code (OTP) computed offline on the user's registered phone.

The system does not ask for the same proof every time. It computes a **risk score (0–100)** and
picks one of four protection levels. A trusted user standing next to the device opens the vault with
a fingerprint alone. A suspicious attempt needs codes from **two different people's phones**.

Phase 1 delivers the complete logic as a browser application. The fingerprint and proximity inputs
are simulated through a replaceable interface, so Phase 2 can plug in real hardware without
redesigning the system.

## 2. Background and problem statement

- Password-protected folders and archives depend on one secret, which can be guessed, phished or
  shared.
- A fingerprint alone can be spoofed and cannot be changed once it leaks.
- Fixed two-factor checks treat every login the same. They are either annoying for trusted
  situations or too weak for suspicious ones.
- Codes sent over SMS or radio can be intercepted, and codes collected in advance can be replayed.

**The need:** confidential files that open easily for the right person in a normal situation, ask
for stronger proof as risk grows, never send secrets over the air, and leave a tamper-evident record
of every attempt.

## 3. Business objectives and success metrics

| ID | Objective | Success metric | Phase 1 result |
|---|---|---|---|
| OBJ-1 | Protect files with strong, standard encryption | AES-256-GCM, PBKDF2-SHA-256 ≥ 600,000 iterations, every single-byte change detected | Met: all 101 header bytes plus body and tag flips detected |
| OBJ-2 | Adapt authentication strength to risk | 4 levels selected exactly as the risk table specifies | Met: the section 4 table matches exactly |
| OBJ-3 | Prevent use of stolen, replayed or pre-collected codes | Replay, cross-account, cross-level and wrong-request codes rejected | Met |
| OBJ-4 | Dual control for high-risk access | L3 needs two different registered accounts, one of them an approver | Met |
| OBJ-5 | Resist brute force | Escalating per-account lockout that survives a page refresh | Met |
| OBJ-6 | Accountability | Append-only, hash-chained audit log in which edits are detectable | Met |
| OBJ-7 | Hardware-ready design | Inputs and decision logic behind interfaces with fixed messages | Met: provider stub and message spec documented |
| OBJ-8 | Usable on a projector and a phone | Dark high-contrast UI, large OTP digits, works offline from `file://` | Met |

## 4. Scope

### 4.1 In scope (Phase 1)

- Browser application (`index.html`) in plain HTML, CSS and JavaScript with no libraries, running from
  `file://` in Chrome or Edge.
- Separate offline phone authenticator page (`phone.html`).
- Simulated inputs: fingerprint account, match score, hotspot RSSI and failure injection, plus
  one-click scenarios.
- Risk engine, four protection levels, account-based OTP at three levels, key-release Gate.
- `.biovault` container: seal and open files or folders, preview, export, tamper test.
- Confidential App whose records are stored encrypted inside the vault.
- Account management: enroll, revoke, re-activate, pairing string, admin unlock.
- Hash-chained audit log: verify, export CSV/JSON, import, clear.
- Settings panel for all thresholds, built-in self-tests and automated browser tests.
- Documentation: README, hardware integration guide, this BRD, verification report.

### 4.2 Out of scope (Phase 1)

- Real fingerprint sensor, ESP32 firmware and real Wi-Fi scanning (Phase 2).
- Network or cloud services, user login servers, SMS or e-mail codes.
- Multi-device synchronisation of vaults or Gate state.
- Protection against an attacker who already controls the browser profile. This is a documented
  Phase 1 limitation that Phase 2 removes.

## 5. Stakeholders and users

| Role | Description | Main needs |
|---|---|---|
| Vault owner (end user) | Registered account holder who opens the vault, e.g. Sindhuja | Fast access when safe; clear instructions when a code is needed |
| Approver | A second registered account with approval rights (Roshini, Sindhuja) | Confirm high-risk (L3) access from their own phone |
| Non-approver user | Registered user without approval rights (Aradhanaa) | Own access only; cannot approve others |
| Administrator | Manages accounts and settings in the simulation | Enroll and revoke accounts, show pairing strings, clear lockouts, read the audit log |
| Auditor / evaluator | Reviews security and the evidence trail | Verifiable log, honest limitations, reproducible tests |
| Hardware team (Phase 2) | Builds the ESP32 device | Stable interfaces and message formats |

**Demo accounts** (created automatically on first start):

| Account | Fingerprint IDs | Can approve L3 |
|---|---|---|
| Roshini | #1, #2 | Yes |
| Sindhuja | #3, #4 | Yes |
| Aradhanaa | #5, #6 | No |

## 6. Assumptions and constraints

- **C-1** Software only: no hardware purchases in Phase 1.
- **C-2** Plain HTML/CSS/JS, classic scripts, `window.BC` namespace, no libraries, no build step.
- **C-3** Must run by double-clicking `index.html` (`file://`) in current Chrome or Edge.
- **C-4** No network calls. OTP codes are never sent over Wi-Fi or any radio; they are typed by hand.
- **C-5** Proximity is passive. It only feeds the risk score and never authenticates anyone.
- **A-1** Each user keeps their registered phone with them, and the phone's clock is accurate to
  within about 30 s (needed for L1).
- **A-2** For Phase 1 the browser profile is trusted. Gate state is stored in `localStorage`, marked
  "SIMULATION ONLY; becomes ESP32 firmware later".

## 7. Business requirements

| ID | Business requirement | Priority |
|---|---|---|
| BR-1 | Confidential files must be stored only in encrypted form and open only after a successful authentication decision. | Must |
| BR-2 | The required proof must scale with the measured risk of each attempt. | Must |
| BR-3 | OTP codes must belong to one account; a code from another person's phone must not work. | Must |
| BR-4 | Codes must not be reusable, collectable in advance, or valid at a different level. | Must |
| BR-5 | High-risk access must need agreement from two different registered people. | Must |
| BR-6 | Repeated failures must lock the account with increasing delays that cannot be bypassed by refreshing. | Must |
| BR-7 | Every attempt and every security event must be recorded in a log where tampering is detectable. | Must |
| BR-8 | Any modification of a vault file must be detected and reported. | Must |
| BR-9 | Administrators must be able to add and remove users without re-encrypting vaults. | Must |
| BR-10 | Hardware-dependent inputs and the decision logic must be replaceable by the Phase 2 device. | Must |
| BR-11 | The system must be demonstrable to an audience: clear visuals, one-click scenarios, self-tests. | Should |
| BR-12 | A vault owner should be able to demand a minimum protection level for a specific vault. | Should |

## 8. Functional requirements

### 8.1 Inputs (InputProvider)

| ID | Requirement | Traces to |
|---|---|---|
| FR-1 | The provider returns `{fingerprintId, matchScore 0–100, rssi -90…-30 or null, source}`. | BR-10 |
| FR-2 | The simulator offers an account dropdown (3 accounts + "Unknown finger"), match slider, RSSI slider with a "Hotspot not found" option and near/moderate/far bands. | BR-11 |
| FR-3 | "Inject failed attempt" uses the Gate's failure path, so history and lockouts come from Gate state. | BR-6 |
| FR-4 | One-click scenarios: Trusted User (100 %, -45), Moderate Risk (85 %, -72), Spoof/Anomaly (45 %, no hotspot, 2 failures), Wrong Finger (30 %). | BR-11 |
| FR-5 | A Web Serial provider stub with the same interface exists for Phase 2. | BR-10 |

### 8.2 Risk engine

| ID | Requirement | Traces to |
|---|---|---|
| FR-6 | The risk engine is a pure function of match score, RSSI and recent failures. | BR-2 |
| FR-7 | Hard rules come first: an unknown, unregistered or revoked finger is denied before any challenge; a match below 40 % is denied and counted as a failure; a locked account answers "lockout" with the seconds remaining. | BR-2, BR-6 |
| FR-8 | Risk = biometric + proximity + history, with output `{score, breakdown, level, reasons}` (formulas in section 10). | BR-2 |
| FR-9 | All weights, bands and limits are configurable (`js/config.js` and the Settings panel). | BR-11 |

### 8.3 Authentication levels and OTP

| ID | Requirement | Traces to |
|---|---|---|
| FR-10 | Direct (risk 0–5): fingerprint only. Can be disabled, in which case the band merges into L1. | BR-2 |
| FR-11 | L1 (6–30): account TOTP, 30 s step, current or previous step accepted, used steps never accepted again; 3 tries, 120 s window. | BR-3, BR-4 |
| FR-12 | L2 (31–70): the lock shows a random 8-digit request number; the phone computes the 6-digit response for that number only; 2 tries, 60 s window. | BR-4 |
| FR-13 | L3 (71–100): owner and approver each answer the request number with their own secret and their own domain label; the approver must be a different, active account with approval rights; 1 try, 45 s window; failure means an ALERT plus a 10-minute lockout. | BR-5 |
| FR-14 | Code = HMAC-SHA-256 with RFC 4226 dynamic truncation, 6 digits, with domain labels `BC\|L1\|`, `BC\|L2\|`, `BC\|L3O\|`, `BC\|L3A\|`; constant-time comparison. | BR-3, BR-4 |
| FR-15 | Per-account escalating lockout of 30, 60, 120 s … (cap 3600 s), starting at the 3rd consecutive failure and reset on success. Expired or abandoned challenges count as failures. All counters persist. | BR-6 |

### 8.4 Gate and key release

| ID | Requirement | Traces to |
|---|---|---|
| FR-16 | The Gate alone owns accounts, secrets, sessions, tries, windows, lockouts and the 256-bit gate secret. Its API is `start(readings)` and `verify(sessionId, codes, approverId)`. | BR-1, BR-10 |
| FR-17 | The Gate releases key material only for a Direct grant or a successful verify. The release is wrapped with AES-256-GCM under HKDF-SHA-256(codes, session nonce, session/level/account/approver). | BR-1, BR-4 |
| FR-18 | The app unwraps a release only with the codes the user typed and its own session context. Old releases, other levels and other codes fail. | BR-4 |
| FR-19 | Optional vault floor: effective level = max(risk level, floor). The floor is stored in the authenticated header and enforced by the released key. | BR-12 |

### 8.5 Vault

| ID | Requirement | Traces to |
|---|---|---|
| FR-20 | The `.biovault` format follows the fixed byte layout (magic `BCVAULT1`, version, iterations, salt, wrap IV, wrapped VMK, data IV, ciphertext and tag). | BR-1 |
| FR-21 | A random VMK encrypts the payload. The KEK is derived with PBKDF2-SHA-256(gate key ‖ optional passphrase, 16-byte salt, ≥ 600,000 iterations) and wraps the VMK. | BR-1 |
| FR-22 | The header is authenticated (wrap AAD bytes 0–28, payload AAD the full 101-byte header). File names stay inside the encrypted payload. | BR-8 |
| FR-23 | Seal multiple files or a whole folder; "Create sample vault"; progress bar; up to about 100 MB without freezing the UI. | BR-1, BR-11 |
| FR-24 | File browser with preview (text, image, PDF) and per-file Export. Decryption happens in memory only, and Export is the only write to disk. | BR-1 |
| FR-25 | "Tamper test" flips one random byte of an in-memory copy and shows the integrity failure. | BR-8 |
| FR-26 | "Lock now" and the inactivity timeout wipe decrypted data and revoke preview URLs. | BR-1 |
| FR-27 | Error messages: "Wrong key material or header modified" and "Integrity check failed: vault was modified". | BR-8 |

### 8.6 Confidential App

| ID | Requirement | Traces to |
|---|---|---|
| FR-28 | Records are an encrypted JSON file inside the vault. The page contains no record data until unlock and none after lock. | BR-1 |
| FR-29 | Records can be added or deleted, then saved by re-sealing the vault with fresh salt and IVs. | BR-1 |

### 8.7 Accounts

| ID | Requirement | Traces to |
|---|---|---|
| FR-30 | Account = `{id, name, fingerprintIds[], secret (256-bit), canApprove, active, fails, lockUntil, usedSteps[]}`. | BR-3 |
| FR-31 | Enroll (new secret and fingerprint IDs), Revoke, Re-activate, Show pairing string (Base32/hex with copy button), Admin unlock. Every action is audited. | BR-9 |

### 8.8 Phone page

| ID | Requirement | Traces to |
|---|---|---|
| FR-32 | Pair once by pasting the pairing string (stored only on that phone); "Forget secret". | BR-3 |
| FR-33 | L1: large rotating code with a 30 s countdown ring. L2: request number in, response out. L3: same, with an Owner/Approver role switch. | BR-3, BR-5 |
| FR-34 | Fully offline, with an independent OTP implementation and a self-test against the shared test vectors. | C-4 |

### 8.9 Audit log

| ID | Requirement | Traces to |
|---|---|---|
| FR-35 | IndexedDB, append-only. Each entry records session, time, source, account, approver, finger, match, RSSI, risk and breakdown, level, mechanism, tries, OTP result, status and reason. | BR-7 |
| FR-36 | Hash chain: hash_i = SHA-256(hash_{i−1} + canonicalJSON(entry_i)). "Verify chain" names the first broken entry. | BR-7 |
| FR-37 | Export CSV/JSON, Import (to demonstrate a failing verification), Clear with confirmation; summary per level, denied attempts and the last 10 events. | BR-7 |

## 9. Non-functional requirements

| ID | Category | Requirement | Phase 1 evidence |
|---|---|---|---|
| NFR-1 | Security | Only standard primitives via WebCrypto (AES-GCM, HMAC-SHA-256, HKDF, PBKDF2, SHA-256); fresh random IVs and salt for every seal | Self-test "fresh salt and IVs" |
| NFR-2 | Security | Key buffers zeroed after use; decrypted data in memory only | Code review; lock test |
| NFR-3 | Performance | 50 MB seal/unseal without UI freeze (main-thread stall < 1.5 s) | 0.1 s / 0.08 s, stall ≈ 60 ms |
| NFR-4 | Portability | Runs from `file://` in Chrome/Edge with no install and no network | All tests run from `file://` |
| NFR-5 | Reliability | Gate state and lockouts survive refresh and browser restart | Walkthrough §4 and §6 |
| NFR-6 | Usability | Projector-friendly dark theme; phone digits ≥ 3 rem; plain-language hints per level | Screenshots |
| NFR-7 | Maintainability | Strict module separation (Provider / Risk / Gate / Vault / Audit / UI); all numbers in config | Repository layout |
| NFR-8 | Testability | Same self-test suite in the app, in Node and in headless Chrome; automated UI walkthrough | 23 + 34 + 51 checks |
| NFR-9 | Transparency | Honest limitations documented in the README | README §Limitations |

## 10. Business rules

**Risk score**

```
biometric = 50 × (1 − matchScore/100)
proximity = 35 × clamp((−40 − rssi) / 50, 0, 1)      (rssi = null → 35)
history   = min(15, 5 × recentFailures)
risk      = biometric + proximity + history           (0–100, 2 decimals)
```

| Risk | Level | Mechanism | Tries | Window | Guess probability (OTP only) |
|---|---|---|---|---|---|
| 0–5 | Direct | Fingerprint only | – | – | – |
| 6–30 | L1 | Account TOTP | 3 | 120 s | ≈ 6 × 10⁻⁶ |
| 31–70 | L2 | Request-bound OTP | 2 | 60 s | ≈ 2 × 10⁻⁶ |
| 71–100 | L3 | Owner + approver OTP | 1 | 45 s | ≈ 1 × 10⁻¹² |

**Reference cases** (also used as unit tests): 100 %/−40 dBm/0 failures → 0 (Direct);
100 %/−60/0 → 14 (L1); 85 %/−75/0 → 32 (L2); 45 %/not found/2 failures → 72.5 (L3);
30 % → denied.

**Other rules**

- **RULE-1** Unknown, unregistered or revoked finger → denied, and no challenge is created.
- **RULE-2** Match < 40 % → denied, counted as a failure.
- **RULE-3** Lockout from the 3rd consecutive failure: 30 s, then doubling, capped at 3600 s. An L3
  failure is always at least 600 s.
- **RULE-4** An approver must be active, have `canApprove`, and not be the owner.
- **RULE-5** Effective level = max(risk level, vault floor).
- **RULE-6** Creating a vault also needs a successful access attempt.
- **RULE-7** With default weights L3 needs recent failures (or a vault floor), because the maximum
  risk without history is 65.

## 11. Use cases

| ID | Use case | Actor | Main flow | Outcome |
|---|---|---|---|---|
| UC-1 | Pair phone | User, admin | Admin clicks "Show pairing string" → user pastes it into phone.html | Phone generates that account's codes |
| UC-2 | Create vault | User | Choose files/folder or sample → set passphrase/floor → authenticate → seal | Locked `.biovault` ready to download |
| UC-3 | Open, low risk | User | Finger near the device → Gate grants Direct | Files decrypted in memory |
| UC-4 | Open, L1 | User | Gate shows L1 → user types the phone's current code | Files decrypted |
| UC-5 | Open, L2 | User | Lock shows request number → user types it into the phone → types the response | Files decrypted |
| UC-6 | Open, L3 | Owner, approver | Request number → owner code (Owner role) + approver chosen + approver code (Approver role) | Files decrypted, or ALERT and 10 min lockout |
| UC-7 | Edit confidential records | User | Unlock → add/delete record → Save & re-seal | New encrypted vault version |
| UC-8 | Detect tampering | Auditor | Tamper test, or load a modified file | Integrity failure, TAMPER_DETECTED logged |
| UC-9 | Manage users | Admin | Enroll / revoke / re-activate / admin unlock | Gate state updated, audited |
| UC-10 | Audit review | Auditor | Verify chain → export → (edit → import → verify fails) | Proof of log integrity |

## 12. Data requirements

| Data | Location (Phase 1) | Content | Protection |
|---|---|---|---|
| Gate state | `localStorage` `bc.gate.state.v1` | Gate secret, accounts with OTP secrets, sessions, lockouts | None in Phase 1 (documented); ESP32 flash in Phase 2 |
| Phone pairing | Phone page `localStorage` `bc.phone.<slot>` | One account's pairing string | Device possession |
| Vault | `.biovault` file (user-controlled) | Header plus encrypted payload (manifest, files) | AES-256-GCM, authenticated header |
| Audit log | IndexedDB `biocrypt-audit` | Entries with prevHash and hash | Hash chain (tamper-evident) |
| Settings | `localStorage` `bc.config.overrides.v1` | Overrides of `js/config.js` | None needed |

## 13. Security analysis (threats and mitigations)

| Threat | Mitigation | Residual risk |
|---|---|---|
| Stolen or copied vault file | AES-256-GCM, PBKDF2 600k, key held by the Gate | Gate secret readable in the Phase 1 browser profile |
| Fingerprint spoof | Low match raises risk; < 40 % is denied; OTP needed above Direct | Sensor liveness only in Phase 2 |
| Spoofed hotspot | Proximity can only lower risk; OTP is still needed above risk 5 | Direct can be disabled |
| Phished or pre-collected code | L2/L3 bind codes to a one-time request number | A victim answering a live challenge |
| Replayed code | L1 used steps recorded; release bound to the session nonce | – |
| Code from another account | Code tied to the account secret of the matched finger | – |
| Brute force | Few tries, short windows, escalating persistent lockouts | – |
| Insider approving themself | Approver ≠ owner, must have approval rights, both codes checked without early exit | Collusion of two approvers |
| Vault header edit (e.g. lowering the floor) | Header in AAD; floor-bound release key | – |
| Audit log edit | SHA-256 hash chain; verify names the first broken entry | Whole-log rewrite (anchor the head hash in Phase 2) |

## 14. Acceptance criteria and verification (traceability)

All results come from real runs on 31 Dec 2026 (Chrome 159, headless, `file://`; Node 24).

| Acceptance test (spec §12) | Requirements | Verified by | Result |
|---|---|---|---|
| Risk table matches exactly; each level shows correct mechanism, tries and window | FR-8, FR-10…13 | Self-test; walkthrough §2–§6 | ✅ |
| Right finger + own phone code opens at L1 | FR-11, FR-17 | Walkthrough §3 (Sindhuja) | ✅ |
| Right finger + another account's code rejected | BR-3 | Walkthrough §3, §7 | ✅ |
| Same L1 code reused rejected | FR-11 | Walkthrough §3 | ✅ |
| L2 code for a different request rejected; L1 code at L2 rejected | FR-12, FR-14 | Walkthrough §5; e2e | ✅ |
| L3 wrong approver code / approver = owner / non-approver rejected; ALERT + 10 min lockout | FR-13 | Self-test; walkthrough §6 | ✅ |
| Challenge expiry rejects late codes | FR-15 | Self-test | ✅ |
| Lockout and countdown survive a page refresh | FR-15, NFR-5 | Walkthrough §6 | ✅ |
| Revoked account denied before any challenge | FR-7 | Walkthrough §7 | ✅ |
| Release blob from an earlier session cannot be unwrapped | FR-18 | Self-test | ✅ |
| Any single flipped vault byte → integrity failure logged as TAMPER_DETECTED | FR-22, FR-25 | Self-test (111 flips); walkthrough §3 | ✅ |
| Audit chain verifies, then fails after an edited CSV row is re-imported | FR-36, FR-37 | Walkthrough §9 | ✅ |
| Phone page and app produce identical codes for test vectors | FR-34 | Self-test; phone self-test | ✅ |
| 50 MB file seals and unseals without freezing the UI | NFR-3 | Self-test (full) | ✅ |

Totals: self-tests 23/23 (Node and Chrome), UI end-to-end 34/34, Sindhuja walkthrough 51/51.
The details are in `docs/verification-report.md`, with screenshots in `docs/screenshots/`.

## 15. Roadmap

| Phase | Deliverable | Status |
|---|---|---|
| 1 | Software simulation, all logic, tests, documentation | Done |
| 2a | ESP32-S2 + R307S reading over Web Serial (`webserial-provider.js`) | Planned |
| 2b | Gate re-implemented in ESP32 firmware with the same `start`/`verify` messages; secrets in flash | Planned |
| 2c | RTC or time sync for L1; calibration of R307S confidence → match %; RSSI smoothing | Planned |
| 3 | Optional: anchor the audit head hash on the device; ECDH-protected release over serial | Idea |

## 16. Project risks

| Risk | Impact | Mitigation |
|---|---|---|
| R307S confidence does not map linearly to a match percentage | Wrong levels | Calibration step, configurable `minMatchScore` and weights |
| RSSI fluctuates indoors | Level flapping | Median of several scans; wide bands; history term |
| ESP32 clock drift breaks L1 | Valid codes rejected | RTC module or time set over serial; previous step accepted |
| Web Serial blocked on `file://` in some Chrome versions | Device not reachable | Serve from `localhost` |
| Phone lost | User cannot pass L1–L3 | Admin revokes and re-enrolls with a new secret |

## 17. Glossary

| Term | Meaning |
|---|---|
| OTP | One-time password: a 6-digit code |
| TOTP | Time-based OTP (changes every 30 s) |
| RSSI | Received signal strength in dBm (−30 is strong, −90 is weak) |
| Gate | The component that decides and releases keys (browser now, ESP32 later) |
| Gate secret | Random 256-bit value held only by the Gate; vault keys derive from it |
| VMK / KEK | Vault master key (encrypts files) / key-encryption key (wraps the VMK) |
| AAD | Additional authenticated data: bytes protected against change but not encrypted |
| Vault floor | Minimum level a vault always demands |
| Request number | Random 8-digit number shown by the lock for L2/L3 |

## 18. Sign-off

| Role | Name | Signature | Date |
|---|---|---|---|
| Project member | | | |
| Project member | | | |
| Project member | | | |
| Guide / evaluator | | | |
