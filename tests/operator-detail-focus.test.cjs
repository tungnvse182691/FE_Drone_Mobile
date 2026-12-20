const test = require('node:test');
const assert = require('node:assert/strict');
const { drone, id } = require('./package45-drone.test.cjs');

const task = { id: id(2), projectId: id(3), operatorId: id(1), status: 'ACCEPTED', version: 'AAAAAAAAAAE=', scope: [] };
function mount(t, read) {
  const params = { projectId: task.projectId, surveyTaskId: task.id };
  const route = drone('request-detail', {}, { params });
  route.render();
  const mounted = route.nodes()[0];
  assert.equal(mounted.type.name, 'SurveyTaskDetail');
  assert.deepEqual(structuredClone(mounted.props.params), params);
  route.unmount();
  let focus, blur;
  const s = drone('request-detail', {}, {
    exportName: mounted.type.name, expose: mounted.type.name, props: mounted.props,
    moduleFactories: { 'expo-router': ({ react, modules }) => ({ ...modules['expo-router'],
      useFocusEffect: fn => {
        focus = fn;
        react.useEffect(() => { blur = fn(); return () => blur?.(); }, [fn]);
      },
    }) },
  });
  t.after(() => s.unmount());
  s.h.client.get = async url => {
    assert.equal(url, '/survey-tasks/' + task.id);
    const data = read();
    return { data, headers: { etag: '"' + data.version + '"' } };
  };
  s.h.client.post = () => assert.fail('Opening detail must not submit anything');
  s.render();
  return { s, refocus: () => { blur(); blur = focus(); },
    panel: () => s.nodes().find(n => n.type === 'SurveyDatasetPanel')?.props };
}

test('Operator detail rereads real task status on return from upload', async t => {
  let reads = 0;
  const { s, refocus, panel } = mount(t, () => ++reads === 1 ? task :
    { ...task, status: 'SUBMITTED', version: 'AAAAAAAAAAI=' });
  await s.flush();
  assert.equal(reads, 1);
  assert.equal(panel().writable, true);
  const previous = panel().authorize();
  refocus();
  assert.equal(previous.isCurrent(), false);
  await s.flush();
  assert.equal(reads, 2);
  assert.match(JSON.stringify(s.nodes()), /Đã nộp/);
  assert.equal(panel().writable, false);
  assert.equal(panel().etag, '"AAAAAAAAAAI="');
});

test('Operator opens only a server-authorized supplement for the current project and session', async t => {
  for (const patch of [{ supplementTaskId: null }, { id: id(7) }, { projectId: id(9) },
    { operatorId: id(8) }, { supplementTaskId: task.id }, { supplementTaskId: 'invalid' }, {}]) {
    const { s, panel } = mount(t, () => ({ ...task, status: 'SUPPLEMENT_REQUIRED', supplementTaskId: id(4), ...patch }));
    await s.flush();
    const action = s.nodes().find(n => n.props.testID === 'survey-open-supplement');
    if (Object.keys(patch).length) {
      assert.equal(action, undefined);
      assert.equal(s.nav.length, 0);
      if (patch.supplementTaskId === null) assert.equal(panel().writable, false);
      else assert.equal(panel(), undefined);
      continue;
    }
    assert.equal(panel().writable, false);
    action.props.onPress();
    assert.deepEqual(structuredClone(s.nav.at(-1)), { pathname: '/(drone)/request-detail',
      params: { projectId: task.projectId, surveyTaskId: id(4) } });
    s.h.login('DRONE_OPERATOR', id(8));
    action.props.onPress();
    assert.equal(s.nav.length, 1);
  }
});
