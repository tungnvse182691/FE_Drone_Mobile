const test = require('node:test');
const assert = require('node:assert/strict');
const {drone, task} = require('./package45-drone.test.cjs');

test('Decline reveals the focused reason after the keyboard resizes and stops following after blur', async () => {
  const listeners = new Map(); let removed = 0, scrolls = 0;
  const s = drone('request-decline', {
    getOperatorSurveyTaskDetailReal: async () => ({data:task}),
    getOperatorWorkPackageReal: async () => ({data:{task}}),
  }, {params:{taskId:task.id}, moduleFactories:{'react-native':({modules})=>({...modules['react-native'],Keyboard:{
    addListener:(name,fn)=>{listeners.set(name,fn);return{remove(){removed++;}};},
  }})}});
  s.render(); await s.flush();
  assert.equal(s.nodes().find(n => n.type === 'KeyboardAvoidingView').props.behavior,'height');
  const container = s.nodes().find(n => n.type === 'SafeAreaScreen');
  const panel = s.nodes().find(n => n.type === 'DroneTaskCommandPanel');
  assert.equal(typeof panel.props.onReasonFocusChange, 'function');
  container.props.scrollRef.current = {scrollToEnd:()=>{scrolls++;}};
  listeners.get('keyboardDidShow')(); assert.equal(scrolls,0);
  panel.props.onReasonFocusChange(true);
  const focusedScrolls = scrolls;
  listeners.get('keyboardDidShow')();
  container.props.onScrollLayout();
  assert.equal(scrolls,focusedScrolls+2);
  panel.props.onReasonFocusChange(false);
  listeners.get('keyboardDidShow')(); container.props.onScrollLayout();
  assert.equal(scrolls,focusedScrolls+2);
  s.unmount(); assert.equal(removed,1);
});
