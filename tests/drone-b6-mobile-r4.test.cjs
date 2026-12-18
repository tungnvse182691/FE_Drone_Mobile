'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/roadfe-screen.cjs');

const projectId = '6aa0c5d5-bc32-5ba5-b5db-366760cad63f';
const uploadTargetId = 'c44e9278-733d-440a-97f2-4f3aa5d2b774';
const sizeBytes = 800_000_000;
const partSizeBytes = 8 * 1024 * 1024;
const checksumSha256 = 'a'.repeat(64);
const input = {
  purpose: 'SURVEY_VIDEO', projectId, uploadTargetId, fileName: 'drone.mp4',
  mediaType: 'video/mp4', checksumSha256, idempotencyKey: 'm25-key',
  source: { sizeBytes, async readRange(start, end) { return new Uint8Array(end - start); } },
};
const session = { id: 'upload-id', fileId: 'file-id', partSizeBytes, version: 'AAAAAAAAAAE=', status: 'UPLOADING' };
const freshVersion = 'AAAAAAAAAAI=';
const metadata = { id: session.fileId, version: 'file-version', status: 'VERIFIED', mediaType: input.mediaType, sizeBytes, checksumSha256 };

test('M25/M18 reject separate telemetry before any B6 upload or clip request', async () => {
  const h = harness();
  let calls = 0;
  h.client.post = async () => { calls++; return { data: {} }; };
  const api = h.load('src/api/droneB6Api.ts');
  await assert.rejects(api.createB6MissionUploadSessionM25({
    ...input, purpose: 'TELEMETRY', fileName: 'clip.srt', mediaType: 'application/x-subrip', sizeBytes,
  }, 'm25-key'), /b6_original_mp4_required/);
  await assert.rejects(api.attachLegClipM18(projectId, 'mission', 'leg', {
    videoFileId: 'file', telemetryFileId: 'telemetry', geometryVersion: 'g', ifMatch: '"e1"', idempotencyKey: 'm18-key',
  }), /b6_original_mp4_required/);
  assert.equal(calls, 0);
});

test('M16 normalizes the legacy replacement action and permits only the current clip or a child leg', async () => {
  const h = harness();
  const api = h.load('src/api/droneB6LegUpload.ts');
  const mission = {
    state: 'ACCEPTED', uploadTargetId, route: { geometryVersion: 'g' },
    legs: [{ legId: 'parent' }, { legId: 'child', parentLegId: 'parent' }],
    clips: [{ legId: 'parent', clipId: 'current', state: 'SUPPLEMENT_REQUIRED' }],
    supplements: [
      { legId: 'parent', action: 'REPLACE_VIDEO', replacesClipId: 'current' },
      { legId: 'child', action: 'PARTIAL_REFILM', replacesClipId: null },
    ],
  };
  const coverage = { legs: [{ legId: 'parent', clipId: 'current', state: 'SUPPLEMENT_REQUIRED' }], complete: false };
  assert.equal(api.getDroneB6LegUpload(mission, 'parent', coverage)?.replacesClipId, 'current');
  assert.equal(api.getDroneB6LegUpload(mission, 'child', coverage)?.action, 'PARTIAL_REFILM');
  assert.equal(api.getDroneB6LegUpload(mission, 'parent', { ...coverage, complete: true }), null);
  assert.equal(api.getDroneB6LegUpload(mission, 'parent', { ...coverage, legs: [{ legId: 'parent', clipId: 'stale' }] }), null);
  mission.supplements[0].action = 'REPLACE_TELEMETRY';
  h.client.get = async () => ({ data: mission, headers: { etag: '"AAAAAAAAAAE="' } });
  const detail = await h.load('src/api/droneB6Api.ts').getDroneMissionDetailM16(projectId, 'mission');
  assert.equal(detail.data.supplements[0].action, 'REPLACE_VIDEO');
  assert.equal(api.getDroneB6LegUpload(mission, 'parent', coverage)?.action, 'REPLACE_VIDEO');
  assert.equal(api.getDroneB6LegUpload(detail.data, 'parent', coverage)?.replacesClipId, 'current');
  mission.supplements[0].replacesClipId = 'stale';
  assert.equal(api.getDroneB6LegUpload(mission, 'parent', coverage), null);
});

test('M26–M29 resume exactly the 25 missing ACKs with two independent PUTs and serialize reverse-order ACK writes', async () => {
  const h = harness();
  const initial = new Set(Array.from({ length: 72 }, (_, n) => n + 1));
  initial.delete(2);
  const progress = { session, parts: [...initial].map(partNumber => ({ partNumber, etag: '"stored"' })) };
  const attempts = [];
  const checkpoints = [];
  const requests = [];
  let putInFlight = 0;
  let peak = 0;
  let writing = false;
  let completeBody;
  let completeVersion;
  let releasePart2;
  const part2Gate = new Promise(resolve => { releasePart2 = resolve; });

  h.client.post = async (url, body, config) => {
    if (url.endsWith('/part-urls')) {
      requests.push(body.partNumbers);
      return { data: { parts: body.partNumbers.map(partNumber => ({ partNumber, url: 'https://storage.invalid/' + partNumber })) } };
    }
    if (url.endsWith('/complete')) {
      completeBody = body;
      completeVersion = config.headers['If-Match'];
      return { data: { ...session, status: 'VERIFYING' } };
    }
    throw Error('Unexpected POST ' + url);
  };
  h.client.get = async (url) => ({
    data: url.startsWith('/uploads/') ? { ...session, version: freshVersion, status: completeBody ? 'VERIFIED' : 'UPLOADING' } : metadata,
  });

  const api = h.load('src/api/droneB6Api.ts');
  const timing = [];
  const milestones = [];
  await api.uploadB6MissionFileM25ToM29(input, {
    progress, concurrency: 2, onProgress: event => timing.push(event),
    sendStartedAt: 0,
    onTiming(event) {
      if (event.step === 'firstPut' || event.step === 'firstPartAck') {
        assert.equal(event.resumed, true);
        assert.ok(event.elapsedMs >= 0);
        milestones.push(event.step);
        if (event.step === 'firstPut') assert.equal(attempts.length, 0);
        if (event.step === 'firstPartAck') assert.ok(checkpoints.at(-1).includes(73));
      }
    },
    async checkpoint(snapshot) {
      assert.equal(writing, false, 'Concurrent writes can lose acknowledged parts');
      writing = true;
      const numbers = snapshot.parts.map(part => part.partNumber);
      await Promise.resolve();
      assert.deepEqual(snapshot.parts.map(part => part.partNumber), numbers, 'Checkpoint must retain its snapshot');
      checkpoints.push(numbers);
      writing = false;
    },
    async putPart(url, bytes, mediaType, headers) {
      const partNumber = Number(new URL(url).pathname.slice(1));
      assert.equal(headers.Authorization, undefined);
      assert.equal(bytes.byteLength, partNumber === 96 ? 3_082_240 : partSizeBytes);
      attempts.push(partNumber);
      putInFlight++;
      peak = Math.max(peak, putInFlight);
      if (partNumber === 2) await Promise.race([part2Gate, new Promise(resolve => setImmediate(resolve))]);
      if (partNumber === 73) releasePart2();
      putInFlight--;
      return '"part-' + partNumber + '"';
    },
  });
  assert.equal(peak, 2);
  assert.deepEqual(milestones, ['firstPut', 'firstPartAck']);
  assert.deepEqual(attempts, [2, ...Array.from({ length: 24 }, (_, n) => n + 73)]);
  assert.ok(requests.every(batch => batch.length <= 8));
  assert.ok(checkpoints.some(parts => parts.includes(73) && !parts.includes(2)));
  assert.deepEqual(completeBody.parts.map(part => part.partNumber), Array.from({ length: 96 }, (_, n) => n + 1));
  assert.equal(completeVersion, `"${freshVersion}"`);
  assert.equal(timing.findLast(sample => sample.phase === 'TRANSFER').acknowledgedBytes, sizeBytes);
  assert.equal(timing.findLast(sample => sample.phase === 'TRANSFER').resentBytes, 0);
  assert.ok(timing.some(sample => sample.phase === 'VERIFY'));
});

test('M26 refreshes an expired URL before using PUT and M28 retries only the pending verification', async () => {
  const h = harness();
  let signs = 0;
  let readStatus = 0;
  let completes = 0;
  const puts = [];
  const progress = { parts: [] };
  h.client.post = async (url) => {
    if (url === '/uploads') return { data: session };
    if (url.endsWith('/part-urls')) {
      signs++;
      if (signs === 2) throw Object.assign(new Error('Conflict'), { response: { status: 409, data: {
        code: 'upload_part_urls_expired', renewalAllowed: true,
      } } });
      return { data: { parts: [{
        partNumber: 1, url: 'https://storage.invalid/' + signs,
        expiresAt: signs === 1 ? '2000-01-01T00:00:00Z' : '2100-01-01T00:00:00Z',
      }] } };
    }
    if (url.endsWith('/complete')) {
      completes++;
      return { data: { ...session, status: 'VERIFYING' } };
    }
    throw Error('Unexpected POST ' + url);
  };
  h.client.get = async (url) => ({
    data: url.startsWith('/uploads/') ? { ...session, status: ['UPLOADING', 'VERIFYING', 'VERIFIED'][readStatus++] } : { ...metadata, sizeBytes: 16 },
  });
  const api = h.load('src/api/droneB6Api.ts');
  await api.uploadB6MissionFileM25ToM29({ ...input, source: { sizeBytes: 16, async readRange() { return new Uint8Array(16); } } }, {
    progress, verificationDelaysMs: [0],
    async putPart(url) {
      puts.push(new URL(url).pathname);
      return '"1"';
    },
  });
  assert.deepEqual(puts, ['/3']);
  assert.equal(completes, 1);
  assert.equal(readStatus, 3);
});

test('M19 requires literal true, the requested mission and an explicit empty gap list', async () => {
  const h = harness();
  const data = { missionId: 'mission', legs: [], missingIntervals: [], complete: true };
  h.client.get = async () => ({ data });
  const api = h.load('src/api/droneB6Api.ts');
  const readCoverage = () => api.getDroneMissionCoverageM19(projectId, 'mission');
  assert.equal((await readCoverage()).complete, true);
  data.complete = 'true';
  assert.equal((await readCoverage()).complete, false);
  data.complete = true;
  data.missionId = 'another-mission';
  assert.equal((await readCoverage()).complete, false);
  data.missionId = 'mission';
  data.missingIntervals = [{ stripId: 'strip', fromM: 10, toM: 11 }];
  assert.equal((await readCoverage()).complete, false);
  delete data.missingIntervals;
  assert.equal((await readCoverage()).complete, false);
});

test('original MP4 preparation rejects a subtitle renamed to MP4 before the native checksum', async () => {
  const { prepareDroneB6File } = harness().load('src/api/droneB6FileSource.ts');
  const subtitle = Buffer.from(`1\n00:00:00,000 --> 00:00:02,000\nGPS subtitle`);
  const webFile = new File([subtitle], 'drone.mp4', { type: 'video/mp4' });
  let hashed = false;
  let closed = false;
  const nativeFile = {
    size: subtitle.length,
    open() {
      return {
        offset: 0,
        readBytes(length) {
          return new Uint8Array(subtitle.subarray(this.offset, this.offset + length));
        },
        close() { closed = true; },
      };
    },
    async digest() { hashed = true; return checksumSha256; },
  };
  await assert.rejects(prepareDroneB6File(webFile, null, () => {}), /b6_original_mp4_required/);
  await assert.rejects(prepareDroneB6File(undefined, nativeFile, () => {}), /b6_original_mp4_required/);
  assert.equal(closed, true);
  assert.equal(hashed, false);
});

function nativeMp4(bytes) {
  bytes.set(Buffer.from('000000106674797069736f6d00000000', 'hex'));
  const io = { opens: 0, closes: 0, reads: [] };
  const file = {
    size: bytes.length,
    read(offset, length) { return bytes.subarray(offset, offset + length); },
    open() {
      io.opens++;
      return {
        offset: 0,
        async readBytes(length) {
          io.reads.push([this.offset, length]);
          const chunk = file.read(this.offset, length);
          this.offset += chunk.byteLength;
          return chunk;
        },
        close() { io.closes++; },
      };
    },
  };
  return { file, io };
}

test('native MP4 ranges reuse complete reads, assemble short reads and close on EOF, growth or scope loss', async () => {
  const { prepareDroneB6File } = harness().load('src/api/droneB6FileSource.ts');
  const bytes = new Uint8Array(4096 + partSizeBytes).fill(42);
  const { file, io } = nativeMp4(bytes);
  file.digest = async algorithm => {
    assert.equal(algorithm, 'SHA-256');
    return checksumSha256;
  };
  let current = true;
  const steps = [];
  const { source, checksumSha256: digest } = await prepareDroneB6File(undefined, file, () => {
    if (!current) throw Error('scope changed');
  }, sample => steps.push(sample.step));
  assert.equal(digest, checksumSha256);
  const nativeChunk = bytes.subarray(4096);
  file.read = () => nativeChunk;
  assert.ok(await source.readRange(4096, bytes.length) === nativeChunk, 'Return the native part view without copying');
  assert.deepEqual(io.reads, [[0, 4096], [4096, partSizeBytes]]);

  file.read = (offset, length) => bytes.subarray(offset, offset + Math.min(length, 3));
  assert.deepEqual([...await source.readRange(14, 22)], [...bytes.subarray(14, 22)]);
  assert.deepEqual(io.reads.slice(-3), [[14, 8], [17, 5], [20, 2]]);
  file.read = () => nativeChunk.subarray(0, 0);
  await assert.rejects(source.readRange(0, 8), /b6_file_size_changed/);
  file.read = (offset, length) => {
    file.size++;
    return bytes.subarray(offset, offset + length);
  };
  await assert.rejects(source.readRange(0, 8), /b6_file_size_changed/);
  file.size = bytes.length;
  file.read = (offset, length) => {
    current = false;
    return bytes.subarray(offset, offset + length);
  };
  await assert.rejects(source.readRange(0, 8), /scope changed/);
  assert.equal(io.opens, 6);
  assert.equal(io.closes, io.opens);
  assert.deepEqual(steps, ['mp4Header', 'sha256Native']);
});

test('native MP4 JS fallback keeps one handle for bounded SHA-256 reads', async () => {
  const { prepareDroneB6File } = harness().load('src/api/droneB6FileSource.ts');
  const chunkSize = 256 * 1024;
  const bytes = new Uint8Array(2 * chunkSize + 19).fill(147);
  const { file, io } = nativeMp4(bytes);
  const steps = [];
  const prepared = await prepareDroneB6File(undefined, file, () => {}, sample => steps.push(sample.step));
  const realDigest = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  assert.equal(prepared.checksumSha256, realDigest);
  assert.deepEqual(io.reads, [[0, 4096], [0, chunkSize], [chunkSize, chunkSize], [2 * chunkSize, 19]]);
  assert.equal(io.opens, 2);
  assert.equal(io.closes, 2);
  assert.deepEqual(steps, ['mp4Header', 'sha256Js']);
});

async function verifyM27LostResponse(applied) {
  const h = harness();
  const events = [];
  const progress = { parts: [] };
  const sizeBytes = 16;
  const smallInput = { ...input, source: { sizeBytes, async readRange() { return new Uint8Array(sizeBytes); } } };
  let checkpoint;
  let reads = 0;
  let firstComplete;
  h.client.post = async (url, body, options) => {
    if (url === '/uploads') {
      events.push('M25');
      return { data: session };
    }
    if (url.endsWith('/part-urls')) {
      events.push('M26');
      return { data: { parts: [{ partNumber: 1, url: 'https://storage.invalid/1' }] } };
    }
    if (url.endsWith('/complete')) {
      events.push('M27');
      assert.equal(options.headers['Idempotency-Key'], checkpoint.completion.key);
      assert.equal(options.headers['If-Match'], '"' + checkpoint.completion.version + '"');
      assert.deepEqual(body.parts.map(part => [part.partNumber, part.etag]), [[1, '"1"']]);
      const command = { body: structuredClone(body), headers: structuredClone(options.headers) };
      if (!firstComplete) {
        firstComplete = command;
        throw new Error('response lost');
      }
      assert.equal(applied, false);
      assert.deepEqual(command, firstComplete);
      return { data: { ...session, status: 'VERIFYING' } };
    }
    throw Error('Unexpected POST ' + url);
  };
  h.client.get = async (url) => {
    if (url.startsWith('/uploads/')) {
      events.push('M28');
      const status = ['UPLOADING', applied ? 'VERIFYING' : 'UPLOADING', 'VERIFIED'][reads++];
      return { data: { ...session, version: reads < 2 ? session.version : freshVersion, status } };
    }
    events.push('M29');
    return { data: { ...metadata, sizeBytes } };
  };
  const milestones = [];
  const options = {
    progress,
    sendStartedAt: 0,
    onTiming(event) {
      if (event.step === 'firstPut' || event.step === 'firstPartAck') {
        assert.equal(event.resumed, false);
        milestones.push(event.step);
      }
    },
    verificationDelaysMs: [0],
    async checkpoint(value) { checkpoint = structuredClone(value); },
    async putPart() { events.push('PUT'); return '"1"'; },
  };
  const api = h.load('src/api/droneB6Api.ts');
  await assert.rejects(api.uploadB6MissionFileM25ToM29(smallInput, options), /response lost/);
  assert.deepEqual(events, ['M25', 'M26', 'PUT', 'M28', 'M27']);
  assert.deepEqual(milestones, ['firstPut', 'firstPartAck']);
  assert.equal(checkpoint.completed, undefined);
  events.length = 0;
  const result = await api.uploadB6MissionFileM25ToM29(smallInput, { ...options, progress: checkpoint });
  assert.deepEqual(events, applied ? ['M28', 'M28', 'M29'] : ['M28', 'M27', 'M28', 'M29']);
  assert.deepEqual(milestones, ['firstPut', 'firstPartAck']);
  assert.equal(checkpoint.completed, true);
  assert.equal(result.fileId, session.fileId);
}

test('M27 lost response recovers by reading M28 first and sends no duplicate PUT or Complete', async () => {
  await verifyM27LostResponse(true);
});

test('M27 replays the exact Complete request only when M28 says the upload is still in progress', async () => {
  await verifyM27LostResponse(false);
});

test('M27 recovers a legacy intent after an explicit 412 and restart without uploading ACKed parts', async () => {
  const h = harness();
  const legacy = { key: '81000000-0000-4000-8000-000000000123', version: session.version };
  const parts = [{ partNumber: 1, etag: '"saved"' }];
  const progress = { session, parts, completion: legacy };
  const smallInput = { ...input, source: { sizeBytes: 16, async readRange() { assert.fail('Already ACKed'); } } };
  const events = [];
  let disk;
  let accepted = false;
  let interrupted = false;
  let oldRequest;
  h.client.get = async (url) => {
    if (url === `/files/${session.fileId}`) {
      events.push('M29');
      return { data: { ...metadata, sizeBytes: 16 } };
    }
    assert.equal(url, `/uploads/${session.id}`);
    events.push('M28');
    if (interrupted) throw new Error('offline after explicit 412');
    return { data: { ...session, version: freshVersion, status: accepted ? 'VERIFIED' : 'UPLOADING' } };
  };
  h.client.post = async (url, body, { headers }) => {
    assert.equal(url, `/uploads/${session.id}/complete`);
    events.push('M27');
    assert.deepEqual(body, { parts, checksumSha256 });
    assert.equal(headers['Idempotency-Key'], disk.completion.key);
    if (headers['Idempotency-Key'] === legacy.key) {
      oldRequest = body;
      assert.equal(headers['If-Match'], `"${legacy.version}"`);
      interrupted = true;
      throw Object.assign(new Error('precondition failed'), { response: { status: 412, data: { code: 'auth_concurrency_conflict' } } });
    }
    assert.deepEqual(body, oldRequest);
    assert.equal(headers['If-Match'], `"${freshVersion}"`);
    accepted = true;
    return { data: { ...session, status: 'VERIFYING' } };
  };
  const options = {
    progress,
    async checkpoint(snapshot) { disk = structuredClone(snapshot); },
    async putPart() { assert.fail('Already ACKed'); },
  };
  const upload = h.load('src/api/droneB6Api.ts').uploadB6MissionFileM25ToM29;
  await assert.rejects(upload(smallInput, options), /offline after explicit 412/);
  assert.deepEqual(events, ['M28', 'M27', 'M28']);
  assert.deepEqual(disk.completion, { ...legacy, rejectedByPrecondition: true });
  interrupted = false;
  events.length = 0;
  await upload(smallInput, { ...options, progress: disk });
  assert.deepEqual(events, ['M28', 'M27', 'M28', 'M29']);
  assert.equal(disk.completed, true);
  assert.equal(disk.session.id, session.id);
  assert.deepEqual(disk.parts, parts);
  assert.notEqual(disk.completion.key, legacy.key);
});

test('M28 never authorizes a new M27 with a foreign upload, file, part size or invalid version', async () => {
  const h = harness();
  const smallInput = { ...input, source: { sizeBytes: 16, async readRange() { assert.fail('Already ACKed'); } } };
  h.client.post = async () => assert.fail('M28 did not authorize this write');
  const upload = h.load('src/api/droneB6Api.ts').uploadB6MissionFileM25ToM29;
  for (const patch of [{ id: 'foreign-upload' }, { fileId: 'foreign-file' }, { partSizeBytes: 32 }, { version: '"wrong"' }]) {
    h.client.get = async () => ({ data: { ...session, ...patch } });
    const progress = { session, parts: [{ partNumber: 1, etag: '"saved"' }] };
    await assert.rejects(upload(smallInput, { progress }), /b6_file_metadata_session_mismatch|b6_upload_session_version_invalid/);
    assert.equal(progress.completion, undefined);
  }
});

test('M26 session expiry stops retries and keeps the existing upload and its acknowledged parts', async () => {
  const h = harness();
  const progress = { session, parts: [{ partNumber: 1, etag: '"stored"' }] };
  let calls = 0;
  h.client.get = async url => {
    assert.equal(url, '/uploads/' + session.id);
    return { data: session };
  };
  h.client.post = async (url) => {
    calls++;
    assert.equal(url, '/uploads/' + session.id + '/part-urls');
    throw Object.assign(new Error('Conflict'), { response: { status: 409, data: {
      code: 'upload_session_not_uploadable', reason: 'session_expired', renewalAllowed: false,
    } } });
  };
  const api = h.load('src/api/droneB6Api.ts');
  await assert.rejects(api.uploadB6MissionFileM25ToM29(input, { progress }), /b6_upload_session_expired/);
  assert.equal(calls, 1);
  assert.equal(progress.session.id, session.id);
  assert.deepEqual(progress.parts, [{ partNumber: 1, etag: '"stored"' }]);
});

test('M28/M29 recover a verified saved upload with incomplete local ACKs without another mutation', async () => {
  const h = harness();
  const progress = { session, parts: [{ partNumber: 1, etag: '"stored"' }] };
  const reads = [];
  h.client.post = async () => assert.fail('Verified uploads must never send parts or Complete again');
  h.client.get = async url => {
    reads.push(url);
    return { data: url.startsWith('/uploads/') ? { ...session, status: 'VERIFIED' } : metadata };
  };
  const result = await h.load('src/api/droneB6Api.ts').uploadB6MissionFileM25ToM29(input, { progress });
  assert.deepEqual(reads, ['/uploads/' + session.id, '/files/' + session.fileId]);
  assert.equal(result.fileId, session.fileId);
  assert.deepEqual(progress.parts, [{ partNumber: 1, etag: '"stored"' }]);
  assert.equal(progress.completion, undefined);
});
