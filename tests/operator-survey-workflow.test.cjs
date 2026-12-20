const { test } = require('node:test');
const assert = require('node:assert/strict');
const { screen } = require('./helpers/roadfe-screen.cjs');

const video = { name: 'video-fixture.mp4', ref: { purpose: 'SURVEY_VIDEO', checksumSha256: 'a'.repeat(64) }, canCheck: true };
const telemetry = { name: 'video-fixture.srt', ref: { purpose: 'TELEMETRY', checksumSha256: 'b'.repeat(64) }, canCheck: true };

function panel(options = {}) {
  const calls = [];
  const authority = { isCurrent: () => true, taskId: 'task-fixture' };
  let verified = false;
  let unavailable;
  const s = screen('src/components/drone/SurveyDatasetPanel.tsx', {
    exportName: 'SurveyDatasetPanel',
    props: {
      authorize: () => authority, writable: true, etag: '"AAAAAAAAAAE="', onSubmitted: () => calls.push(['submitted']),
      ...options.props,
    },
    modules: {
      '../Card': { Card: 'Card' }, '../Button': { Button: 'Button' },
      './RecordingDateTimeField': { RecordingDateTimeField: 'RecordingDateTimeField' },
      'expo-document-picker': options.picker ?? {}, 'expo-file-system': {},
      '../../api/droneSurveyDataset': {
        surveyDatasetAvailable: true,
        uploadSurveyFile: options.upload,
        readSurveyDatasetDraft: async () => ({ files: options.files ?? [video, telemetry], pending: options.pending ?? null }),
        readSurveyUploadedFile: async (_, ref) => {
          if (ref.purpose === unavailable) throw new Error('File readback unavailable');
          return verified ? ref.checksumSha256 : null;
        },
        submitSurveyDataset: async (scope, input) => calls.push(['submit', scope, input]),
      },
      '../../api/droneSurveyResources': {
        readEligibleSurveyDrones: async scope => {
          calls.push(['devices', scope]);
          return { items: [{ id: 'device-fixture', serialNo: 'Thiết bị fixture' }], nextCursor: null };
        },
        readSurveyDatasetPage: async scope => {
          calls.push(['datasets', scope]);
          return { items: [{ id: 'dataset-fixture', submittedAt: null, versionNo: 1 }], nextCursor: null };
        },
        readSurveyDatasetCoverage: async (scope, id) => {
          calls.push(['coverage', scope, id]);
          return { coverage: { items: [{ overallCoverage: 'UNKNOWN', scope: { segmentIds: ['fixture'] } }] } };
        },
      },
    },
  });
  return { s, calls, authority, completeFiles: () => { verified = true; },
    failReadback: purpose => { unavailable = purpose; } };
}

test('Operator Survey panel waits for VERIFIED, uses a BE drone, and reads coverage by datasetId', async () => {
  const { s, calls, authority, completeFiles } = panel();
  const button = title => s.nodes().find(node => node.type === 'Button' && node.props.title === title);
  const roles = role => s.nodes().filter(node => node.props?.accessibilityRole === role);
  s.render();
  await s.flush();
  assert.equal(button('Nộp dữ liệu').props.disabled, true);
  assert.ok(roles('checkbox').every(node => node.props.disabled));
  completeFiles();
  button('Kiểm tra trạng thái tệp').props.onPress();
  await s.flush();
  assert.ok(roles('checkbox').every(node => !node.props.disabled));
  roles('checkbox')[0].props.onPress();
  s.render();
  roles('checkbox')[1].props.onPress();
  s.render();
  button('Tải danh sách thiết bị').props.onPress();
  await s.flush();
  roles('radio')[0].props.onPress();
  s.render();
  s.nodes().find(node => node.type === 'RecordingDateTimeField').props.onChangeText('2026-12-20 15:30');
  s.render();
  assert.equal(button('Nộp dữ liệu').props.disabled, false);
  button('Nộp dữ liệu').props.onPress();
  await s.flush();
  assert.equal(calls[1][1], authority);
  assert.equal(calls[1][2].deviceId, 'device-fixture');
  assert.equal(calls[1][2].files.length, 2);
  assert.equal(calls[2][0], 'submitted');
  button('Xem dữ liệu đã nộp').props.onPress();
  await s.flush();
  button('Độ phủ của bộ dữ liệu phiên bản 1').props.onPress();
  await s.flush();
  assert.deepEqual(calls.at(-1), ['coverage', authority, 'dataset-fixture']);
  assert.match(JSON.stringify(s.nodes()), /Chưa đánh giá/);
  s.unmount();
});

test('Operator Survey panel can reconcile a pending submission after the task becomes read-only', async () => {
  const { s, calls, authority } = panel({ pending: 'current', props: { writable: false } });
  s.render();
  await s.flush();
  const button = title => s.nodes().find(node => node.type === 'Button' && node.props.title === title);
  assert.equal(button('Nộp dữ liệu'), undefined);
  button('Đối soát lần nộp').props.onPress();
  await s.flush();
  assert.deepEqual(calls, [['submit', authority, undefined], ['submitted']]);
  s.unmount();
});

async function prepareSubmission(s) {
  const button = title => s.nodes().find(node => node.type === 'Button' && node.props.title === title);
  s.render();
  await s.flush();
  button('Tải danh sách thiết bị').props.onPress();
  await s.flush();
  s.nodes().find(node => node.props?.accessibilityRole === 'radio').props.onPress();
  s.render();
  s.nodes().find(node => node.type === 'RecordingDateTimeField').props.onChangeText('2026-12-20 15:30');
  s.render();
  return button;
}

test('Operator Survey panel enables submission with only one VERIFIED MP4', async () => {
  const { s, calls, completeFiles } = panel({ files: [video] });
  completeFiles();
  const button = await prepareSubmission(s);
  s.nodes().find(node => node.props?.accessibilityRole === 'checkbox').props.onPress();
  s.render();
  assert.equal(button('Nộp dữ liệu').props.disabled, false);
  assert.ok(button('Chọn nhật ký SRT (tùy chọn)'));
  button('Nộp dữ liệu').props.onPress();
  await s.flush();
  const input = calls.find(([event]) => event === 'submit')[2];
  assert.equal(input.files.length, 1);
  assert.equal(input.files[0], video.ref);
  s.unmount();
});

test('Operator Survey panel blocks SRT alone and retains a selected SRT after a readback error', async () => {
  const { s, calls, completeFiles, failReadback } = panel();
  completeFiles();
  const button = await prepareSubmission(s);
  const file = index => s.nodes().filter(node => node.props?.accessibilityRole === 'checkbox')[index];
  file(1).props.onPress();
  s.render();
  assert.equal(button('Nộp dữ liệu').props.disabled, true);
  file(0).props.onPress();
  s.render();
  assert.equal(button('Nộp dữ liệu').props.disabled, false);
  failReadback('TELEMETRY');
  button('Kiểm tra trạng thái tệp').props.onPress();
  await s.flush();
  assert.equal(button('Nộp dữ liệu').props.disabled, true);
  assert.equal(file(1).props.accessibilityState.checked, true);
  button('Nộp dữ liệu').props.onPress();
  assert.equal(calls.some(([event]) => event === 'submit'), false);
  assert.equal(file(1).props.disabled, false);
  file(1).props.onPress();
  s.render();
  assert.equal(button('Nộp dữ liệu').props.disabled, false);
  s.unmount();
});

test('Survey picker discards a selected video after logout', async () => {
  let resolve, current = true, uploads = 0, picks = 0;
  const selected = new Promise(done => { resolve = done; });
  const { s } = panel({ props: { authorize: () => ({ isCurrent: () => current }) },
    picker: { getDocumentAsync: () => { picks++; return selected; } }, upload: () => { uploads++; } });
  s.render();
  await s.flush();
  s.nodes().find(n => n.props.title === 'Chọn video MP4').props.onPress();
  await s.flush();
  assert.equal(picks, 1);
  current = false;
  resolve({ canceled: false, assets: [{ name: 'private-video.mp4', uri: 'private', size: 200 }] });
  await s.flush();
  assert.equal(uploads, 0);
  assert.doesNotMatch(JSON.stringify(s.nodes()), /private-video/);
  s.unmount();
});
