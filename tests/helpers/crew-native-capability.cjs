const ready = {
  available: true, apiLevel: 28, securityProfile: 'KEYSTORE_SIGN_WRAPPED_ECDH',
  keysetStatus: 'READY', canProvision: false, existingKeysUsable: true,
  storageUsable: true, signingUsable: true, agreementUsable: true,
  securityLevel: { signing: 'HARDWARE_UNSPECIFIED', agreement: 'SOFTWARE_WRAPPED_AES_GCM', wrapping: 'HARDWARE_UNSPECIFIED' },
};
const missing = {
  ...ready, keysetStatus: 'MISSING', canProvision: true, existingKeysUsable: false,
  signingUsable: false, agreementUsable: false, securityLevel: { signing: 'MISSING', agreement: 'MISSING', wrapping: 'MISSING' },
};
const bridge = (deviceId, capability=ready) => ({
  offlineNative: { installationId: async () => deviceId, capability: async () => capability },
  offlineQaNativeFor: () => null, offlineQaWrappedSoftwareAllowed: () => false,
});
module.exports = { ready, missing, bridge };
