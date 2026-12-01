package roadguard.probe;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;

/** Separate instrumentation APK. No app data or API commands are read or changed. */
public final class OppoAndroid9CryptoProbe extends Instrumentation {
  private Bundle options;
  private String stage = "preflight";

  @Override public void onCreate(Bundle arguments) {
    super.onCreate(arguments);
    options = arguments;
    start();
  }

  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      Context context = getTargetContext();
      String phase = options == null ? null : options.getString("phase");
      require("create".equals(phase) || "reopen".equals(phase), "probe_phase_required");
      require(Build.VERSION.SDK_INT == 28 && "CPH2073".equalsIgnoreCase(Build.MODEL)
          && (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0, "probe_target_not_allowed");
      inspect(context, phase, result);
      result.putString("status", "PASS");
      finish(Activity.RESULT_OK, result);
    } catch (Exception | AssertionError failure) {
      result.putString("status", "FAIL");
      result.putString("stage", stage);
      result.putString("exception", failure.getClass().getSimpleName());
      finish(Activity.RESULT_CANCELED, result);
    }
  }

  private void inspect(Context context, String phase, Bundle result) throws Exception {
    String namespace = "roadguard.qa.oppo.android9.probe.v1";
    String signAlias = namespace + ".sign", wrapAlias = namespace + ".wrap";
    SharedPreferences preferences = context.getSharedPreferences(namespace, Context.MODE_PRIVATE);
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    stage = "key_lifecycle";
    boolean create = OppoQaProbeCrypto.needsCreation(preferences.getBoolean("started", false),
        store.containsAlias(signAlias), store.containsAlias(wrapAlias),
        preferences.contains("peer") && preferences.contains("sealed"));
    require(preferences.contains("peer") == preferences.contains("sealed"), "probe_partial_record");
    require(create == "create".equals(phase), "probe_wrong_phase");
    if (create) createProbeKeys(preferences, signAlias, wrapAlias, namespace);

    stage = "key_custody";
    PrivateKey sign = (PrivateKey) store.getKey(signAlias, null);
    SecretKey wrap = (SecretKey) store.getKey(wrapAlias, null);
    require(sign != null && wrap != null && sign.getEncoded() == null && wrap.getEncoded() == null, "probe_exportable_or_missing_keystore_key");
    KeyInfo signingInfo = KeyFactory.getInstance("EC", "AndroidKeyStore").getKeySpec(sign, KeyInfo.class);
    KeyInfo wrapInfo = (KeyInfo) SecretKeyFactory.getInstance("AES", "AndroidKeyStore").getKeySpec(wrap, KeyInfo.class);
    result.putString("signingCustody", level(signingInfo));
    result.putString("wrappingCustody", level(wrapInfo));
    result.putString("agreementCustody", "SOFTWARE_WITH_KEYSTORE_AES_GCM_AT_REST");

    Class<?> codec = Class.forName("roadguard.offline.StrictP256", true, context.getClassLoader());
    String signingSpki = base64(store.getCertificate(signAlias).getPublicKey().getEncoded());
    String agreementSpki = preferences.getString("peer", "");
    require(!signingSpki.equals(agreementSpki), "probe_duplicate_keys");

    stage = "p1363";
    byte[] signature = (byte[]) codec.getMethod("sign", PrivateKey.class, String.class)
        .invoke(null, sign, OppoQaProbeCrypto.MANIFEST);
    require(signature.length == 64 && (Boolean) codec.getMethod("verify", String.class, String.class, String.class)
        .invoke(null, signingSpki, OppoQaProbeCrypto.MANIFEST, base64(signature)), "probe_signature_failed");

    stage = "ecdh";
    java.security.PublicKey agreementPublic = (java.security.PublicKey) codec.getMethod("publicKey", String.class)
        .invoke(null, agreementSpki);
    byte[] sealed = Base64.getDecoder().decode(preferences.getString("sealed", ""));
    byte[] binding = binding(namespace, signingSpki, agreementSpki);
    PrivateKey agreement = OppoQaProbeCrypto.open(wrap, sealed, binding);
    KeyPair other = OppoQaProbeCrypto.softwareP256();
    byte[] left = OppoQaProbeCrypto.agreement(agreement, other.getPublic());
    try {
      byte[] right = OppoQaProbeCrypto.agreement(other.getPrivate(), agreementPublic);
      try {
        require(left.length == 32 && MessageDigest.isEqual(left, right), "probe_agreement_failed");
      } finally {
        Arrays.fill(right, (byte) 0);
      }
    } finally {
      Arrays.fill(left, (byte) 0);
    }
    result.putString("phase", phase);
    result.putString("signingSpki", signingSpki);
    result.putString("agreementSpki", agreementSpki);
    result.putString("p1363", base64(signature));
  }

  private void createProbeKeys(SharedPreferences preferences, String signAlias, String wrapAlias, String namespace) throws Exception {
    require(preferences.edit().putBoolean("started", true).commit(), "probe_marker_write_failed");
    KeyPairGenerator sign = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
    sign.initialize(new KeyGenParameterSpec.Builder(signAlias, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256).build());
    KeyPair signing = sign.generateKeyPair();
    KeyGenerator wrap = KeyGenerator.getInstance("AES", "AndroidKeyStore");
    wrap.init(new KeyGenParameterSpec.Builder(wrapAlias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256).build());
    KeyPair agreement = OppoQaProbeCrypto.softwareP256();
    String signingSpki = base64(signing.getPublic().getEncoded());
    String agreementSpki = base64(agreement.getPublic().getEncoded());
    byte[] sealed = OppoQaProbeCrypto.seal(wrap.generateKey(), agreement.getPrivate(), binding(namespace, signingSpki, agreementSpki));
    require(preferences.edit().putString("peer", agreementSpki).putString("sealed", base64(sealed)).commit(), "probe_record_write_failed");
  }

  private static byte[] binding(String namespace, String sign, String agree) {
    return (namespace + "\n" + sign + "\n" + agree).getBytes(StandardCharsets.US_ASCII);
  }

  private static String level(KeyInfo info) {
    return info.isInsideSecureHardware() ? "HARDWARE_UNSPECIFIED" : "SOFTWARE";
  }

  private static String base64(byte[] value) {
    return Base64.getEncoder().encodeToString(value);
  }

  private static void require(boolean valid, String code) throws GeneralSecurityException {
    if (!valid) throw new GeneralSecurityException(code);
  }
}
