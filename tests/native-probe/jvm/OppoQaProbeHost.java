package roadguard.probe;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.PrivateKey;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import roadguard.offline.StrictP256;

public final class OppoQaProbeHost {
  public static void main(String[] args) throws Exception {
    check(OppoQaProbeCrypto.needsCreation(false, false, false, false));
    check(!OppoQaProbeCrypto.needsCreation(true, true, true, true));
    for (int bits = 1; bits < 15; bits++) {
      try {
        OppoQaProbeCrypto.needsCreation((bits & 8) != 0, (bits & 4) != 0, (bits & 2) != 0, (bits & 1) != 0);
        throw new AssertionError("partial key state accepted");
      } catch (IllegalStateException expected) {
        check("probe_key_loss_or_incomplete_creation".equals(expected.getMessage()));
      }
    }

    KeyPair signing = OppoQaProbeCrypto.softwareP256();
    KeyPair agreement = OppoQaProbeCrypto.softwareP256();
    KeyGenerator keygen = KeyGenerator.getInstance("AES");
    keygen.init(256);
    SecretKey wrap = keygen.generateKey();
    byte[] binding = bytes("test-sandbox/test-actor/test-installation");
    byte[] sealed = OppoQaProbeCrypto.seal(wrap, agreement.getPrivate(), binding);
    reject(null, sealed, binding);
    reject(keygen.generateKey(), sealed, binding);
    for (String wrong : new String[] {"other-sandbox/test-actor/test-installation",
        "test-sandbox/other-actor/test-installation", "test-sandbox/test-actor/other-installation"}) {
      reject(wrap, sealed, bytes(wrong));
    }
    byte[] corrupted = sealed.clone();
    corrupted[corrupted.length - 1] ^= 1;
    reject(wrap, corrupted, binding);

    PrivateKey reopened = OppoQaProbeCrypto.open(wrap, sealed, binding);
    byte[] derived = OppoQaProbeCrypto.agreement(reopened, StrictP256.publicKey(args[0]));
    byte[] proof;
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(derived, "HmacSHA256"));
      proof = mac.doFinal(bytes(OppoQaProbeCrypto.MANIFEST));
    } finally {
      Arrays.fill(derived, (byte) 0);
    }
    System.out.println(base64(signing.getPublic().getEncoded()));
    System.out.println(base64(agreement.getPublic().getEncoded()));
    System.out.println(base64(StrictP256.sign(signing.getPrivate(), OppoQaProbeCrypto.MANIFEST)));
    System.out.println(base64(proof));
  }

  private static void reject(SecretKey key, byte[] sealed, byte[] binding) throws Exception {
    try {
      OppoQaProbeCrypto.open(key, sealed, binding);
      throw new AssertionError("invalid key, wrapping or binding accepted");
    } catch (GeneralSecurityException expected) {
      // Missing and unauthenticated records must stay unreadable.
    }
  }

  private static void check(boolean ok) {
    if (!ok) throw new AssertionError("incorrect probe lifecycle transition");
  }

  private static String base64(byte[] value) {
    return Base64.getEncoder().encodeToString(value);
  }

  private static byte[] bytes(String value) {
    return value.getBytes(StandardCharsets.UTF_8);
  }
}
