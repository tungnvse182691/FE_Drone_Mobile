const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {deferred}=require('./helpers/roadfe-screen.cjs');

// Use the same mounted screen and SQLite boundary as the editor regression suite.
const controls=require('./helpers/roadfe-screen.cjs');
function editorRequire(name){
  if(name==='node:test')return {test:()=>{}};
  if(name!=='./helpers/roadfe-screen.cjs')return require(name);
  return {...controls,screen(file,options){
    return controls.screen(file,{...options,
      timers:{Date:class extends Date {static now(){return 10000;}}},
      modules:{...options.modules,'../../src/components/crew/PointScreen':{
        CrewWorkHeader:'CrewWorkHeader',PointOverview:'PointOverview',
      }},
    });
  }};
}
const scope={require:editorRequire,structuredClone,setTimeout,clearTimeout,AbortController,URL,Uint8Array};
vm.runInNewContext(fs.readFileSync('tests/crew-field-feedback-state.test.cjs','utf8')+
  ';globalThis.editor={mounted,editMeasurement,measurementState,evidenceModal}',scope);
const {mounted,editMeasurement,measurementState,evidenceModal}=scope.editor;

for(const action of ['Done','Back','background','blur','timer']){
  test('autosave combines a burst and saves the last edit on '+action,async t=>{
    const h=await mounted({persistMeasurements:true});
    t.after(()=>h.s.unmount());
    editMeasurement(h);
    for(const value of ['6','7','8']){
      h.s.input('Giá trị đo thực',value);
      await h.s.flush();
    }
    assert.deepEqual(Array.from(h.writes,([m])=>m.value),[6]);
    assert.match(measurementState(h),/Đang lưu/);
    if(action==='Done')h.s.press('Xong số đo này');
    if(action==='Back')evidenceModal(h).props.onRequestClose();
    if(action==='background')h.s.appState('background');
    if(action==='blur')h.blur();
    if(action==='timer')await new Promise(resolve=>setTimeout(resolve,240));
    await h.s.flush();
    assert.deepEqual(Array.from(h.writes,([m])=>m.value),[6,8]);
    assert.equal(h.saved().measurements[0].value,8);
    assert.equal(h.submitted(),false);
  });
}
test('a stale in-flight save cannot leave a spinner or acknowledge the new session',async t=>{
  const h=await mounted({persistMeasurements:true});
  t.after(()=>h.s.unmount());
  editMeasurement(h);
  const wait=deferred();h.setWait(wait);
  h.s.input('Giá trị đo thực','6');await h.s.flush();
  h.switchSession();wait.resolve();await h.s.flush();
  assert.match(measurementState(h),/Chưa lưu được/);
  assert.equal(h.saved().measurements[0].value,5);
});
