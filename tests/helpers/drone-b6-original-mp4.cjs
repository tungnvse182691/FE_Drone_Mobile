'use strict';

// ISO BMFF boxes for testing container sniffing and original byte transfer.
function originalMp4Bytes(...payload) {
  return Uint8Array.of(
    0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 1,
    0, 0, 0, 8 + payload.length, 109, 100, 97, 116, ...payload,
  );
}

module.exports = { originalMp4Bytes };
