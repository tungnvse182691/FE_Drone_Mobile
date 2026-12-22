const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/roadfe-screen.cjs');
const { signedSyncLocalFailure: classify } = harness({modules: {
  './crewOfflineJournal': {}, './crewOfflinePreparation': {}, './crewOfflineWorkflow': {},
  './crewSafetyWorkflow': {}, './crewApi': {isCrewResourceId: () => false},
}}).load('src/api/crewSyncRecovery.ts');

test('NORMAL distinguishes a busy sender, stale source, and invalid batch or operation receipt', () => {
  for (const [message, reason] of Object.entries({
    repair_busy: 'busy', offline_batch_source_changed: 'batch_source_changed',
    offline_batch_receipt_invalid: 'batch_receipt_invalid',
    offline_batch_readback_mismatch: 'batch_readback_mismatch',
    offline_origin_readback_mismatch: 'origin_readback_mismatch',
    offline_checkpoint_invalid: 'checkpoint_invalid', repair_session_changed: 'session_changed',
    repair_reconciliation_pending: 'reconciliation_pending',
  })) assert.equal(classify(Error(message))?.reason, reason, message);
});

test('HTTP failures expose only stable categories and safe text', () => {
  for (const [status, reason] of Object.entries({
    400:'invalid_request', 401:'session_expired', 403:'forbidden', 404:'not_found',
    408:'timeout', 409:'conflict', 412:'version_changed', 428:'precondition_required',
    429:'rate_limited', 500:'service_unavailable', 503:'service_unavailable',
  })) {
    const result = classify({message:'private-value',response:{status:Number(status),data:{code:'private-value'}}});
    assert.equal(result?.reason, reason, status);
    assert.doesNotMatch(result.summary,/private-value/);
  }
  assert.equal(classify(Error('private-value')), null);
});

test('specific reasons take precedence and upload details remain with the photo handler', () => {
  const failure = code => classify({response:{status:409,data:{code}}})?.reason;
  assert.equal(failure('offline_admission_proof_unavailable'), 'admission_proof_unavailable');
  assert.equal(failure('idempotency_key_reused'), 'evidence_restart_conflict');
  assert.equal(classify({uploadStage:'upload_put',response:{status:403}}), null);
  assert.equal(classify({message:'repair_claim_readback_invalid',response:{status:500}})?.reason,'closeout_readback_mismatch');
});
