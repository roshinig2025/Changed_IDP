# Hardware integration (later phase)

The software phase was built so that hardware replaces modules without touching the rest:

| Simulation module | Hardware replacement |
|---|---|
| `js/providers/simulated-provider.js` | `js/providers/webserial-provider.js` (stub with TODOs is already in the repo) |
| `js/core/gate.js` + `localStorage` | Gate firmware on the ESP32-S2, secrets in ESP32 flash (ideally encrypted flash / NVS encryption) |
| Simulator sliders | R307S fingerprint sensor + ESP32 Wi-Fi scan of the account's phone hotspot |

The risk engine, OTP, vault, audit and UI stay the same.

## 1. Input provider: Web Serial

Interface (unchanged):

```js
provider.getReading() -> { fingerprintId: number|null, matchScore: 0..100, rssi: -90..-30|null, source: "esp32" }
```

ESP32 → browser, newline-delimited JSON at 115200 baud:

```json
{"type":"reading","fp":3,"confidence":142,"rssi":[-58,-61,-57,-60,-59]}
{"type":"reading","fp":-1,"confidence":0,"rssi":[]}
```

- `fp`: the R307S page ID of the matched template (`-1` = no match → `fingerprintId: null`).
- `confidence`: R307S match score. Map it to 0..100 % in `confidenceToPercent()` after calibrating
  with real enrolled fingers (keep it monotonic and clamped).
- `rssi`: several scans of **that account's own hotspot SSID**. The provider uses the median, so one
  noisy scan cannot move the level. Empty list = "Hotspot not found" → `rssi: null` → +35 risk.

To switch: in `js/ui/main.js` replace `BC.createSimulatedProvider()` with `BC.createWebSerialProvider()`,
add a "Connect ESP32" button that calls `provider.connect()` (Web Serial needs a user gesture), and
finish the read loop marked `TODO(hardware)`. Web Serial works in Chrome/Edge. Note: some Chrome
versions block Web Serial on `file://`; if so, serve the folder with any static server on `localhost`.

## 2. Gate on the ESP32

Re-implement `gate.js` in firmware with the **same messages**, so `access-flow.js` only changes
transport (serial instead of a function call):

```
→ {"op":"start","floor":2}                       (the ESP32 takes its own reading)
← {"status":"challenge","sid":"…","level":"L2","requestNumber":"12345678","triesLeft":2,"windowSec":60,"expiresAt":…,"risk":{…}}
← {"status":"granted","sid":"…","level":"DIRECT","release":{"nonce":"…","iv":"…","ct":"…"}}
← {"status":"denied","reason":"…"}   |   {"status":"lockout","retry_in":540}

→ {"op":"verify","sid":"…","codes":["123456"],"approverId":null}
← {"status":"granted","release":{…}} | {"status":"retry","triesLeft":1} | {"status":"denied","reason":"…","alert":true}
```

What moves into firmware:

- account table (`id, name, fingerprintIds[], secret, canApprove, active, fails, lockUntil, usedSteps[]`);
- the 256-bit gate secret and the floor-key derivation `HKDF(gateSecret, 0^32, "bc|floor|F")`;
- risk evaluation (`risk-engine.js` is pure; port it 1:1, then re-run the section 4 table as unit tests);
- OTP checks (HMAC-SHA-256 + dynamic truncation, labels `BC|L1|`, `BC|L2|`, `BC|L3O|`, `BC|L3A|`);
  the test vectors in `tests/test-vectors.js` must pass on the ESP32 too;
- release wrapping: HKDF-SHA-256 + AES-256-GCM (mbedTLS on ESP-IDF provides both);
- lockout timers. They need a trustworthy clock: use an RTC, or count lockout time with monotonic
  uptime and persist the remaining time on every change.

The L1 TOTP needs the ESP32's time to be within one 30 s step of the phone. Without network time,
add an RTC module or set the time over serial at startup (and log that it was set).

## 3. What improves

- The gate secret and the account OTP secrets no longer sit in a browser profile, where anyone with
  access to it can read them. That is the main limitation of the simulation.
- Lockouts can no longer be cleared by editing localStorage.
- The browser only ever sees release blobs. Keep the serial link physically local: the release is
  bound to the typed codes, but 6-digit codes are low-entropy, so an attacker who records the serial
  traffic could brute-force an L1 release offline. Hardening option: have the ESP32 encrypt the
  release to a per-session browser key (ECDH) as well.
