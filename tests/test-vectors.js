/* Bio-Crypt Vault: OTP test vectors.
 * Generated with Node's crypto.createHmac (independent of WebCrypto), so they check both
 * js/core/otp.js (app) and js/phone/phone.js (phone) against a third implementation.
 * Format: L1 message = "BC|L1|" + u64be(step); L2 = "BC|L2|" + request;
 *         L3 owner = "BC|L3O|" + request; L3 approver = "BC|L3A|" + request.
 */
window.BC_TEST_VECTORS = [
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L1",
    "step": 0,
    "code": "127531"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L1",
    "step": 1,
    "code": "585031"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L1",
    "step": 56666666,
    "code": "681497"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L1",
    "step": 59000000,
    "code": "755078"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L2",
    "request": "00000000",
    "code": "071760"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "owner",
    "request": "00000000",
    "code": "576440"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "approver",
    "request": "00000000",
    "code": "807115"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L2",
    "request": "12345678",
    "code": "822511"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "owner",
    "request": "12345678",
    "code": "320054"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "approver",
    "request": "12345678",
    "code": "482384"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L2",
    "request": "98765432",
    "code": "817326"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "owner",
    "request": "98765432",
    "code": "420755"
  },
  {
    "secret": "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "kind": "L3",
    "role": "approver",
    "request": "98765432",
    "code": "308499"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L1",
    "step": 0,
    "code": "483499"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L1",
    "step": 1,
    "code": "627181"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L1",
    "step": 56666666,
    "code": "170763"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L1",
    "step": 59000000,
    "code": "455222"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L2",
    "request": "00000000",
    "code": "615835"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "owner",
    "request": "00000000",
    "code": "573540"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "approver",
    "request": "00000000",
    "code": "509155"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L2",
    "request": "12345678",
    "code": "206342"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "owner",
    "request": "12345678",
    "code": "152288"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "approver",
    "request": "12345678",
    "code": "092267"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L2",
    "request": "98765432",
    "code": "445430"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "owner",
    "request": "98765432",
    "code": "817241"
  },
  {
    "secret": "2ce01f75e2109cc487c43be61a468cbeb696e548005a0cf1f8a361952ba3890a",
    "kind": "L3",
    "role": "approver",
    "request": "98765432",
    "code": "233585"
  }
];
