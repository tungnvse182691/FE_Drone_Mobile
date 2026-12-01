package roadguard.probe;

import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Test-only Java primitives. No app account, registration or media access. */
final class OppoQaProbeCrypto {
  static final String MANIFEST = "probe RoadGuard Android 9";
  private static final int IV_BYTES = 12;
  private static final int TAG_BITS = 128;

  static boolean needsCreation(boolean started, boolean signing, boolean wrapping, boolean record) {
    if (!started && !signing && !wrapping && !record) return true;
    if (started && signing && wrapping && record) return false;
    throw new IllegalStateException("probe_key_loss_or_incomplete_creation");
  }

  static KeyPair softwareP256() throws GeneralSecurityException {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
    generator.initialize(new ECGenParameterSpec("secp256r1"));
    return generator.generateKeyPair();
  }

  static byte[] seal(SecretKey key, PrivateKey privateKey, byte[] binding) throws GeneralSecurityException {
    byte[] encoded = privateKey.getEncoded();
    if (encoded == null) throw new GeneralSecurityException("probe_missing_software_pkcs8");
    try {
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, key);
      byte[] iv = cipher.getIV();
      if (iv.length != IV_BYTES) throw new GeneralSecurityException("probe_unexpected_iv_length");
      cipher.updateAAD(binding);
      byte[] ciphertext = cipher.doFinal(encoded);
      byte[] sealed = Arrays.copyOf(iv, iv.length + ciphertext.length);
      System.arraycopy(ciphertext, 0, sealed, iv.length, ciphertext.length);
      return sealed;
    } finally {
      Arrays.fill(encoded, (byte) 0);
    }
  }

  static PrivateKey open(SecretKey key, byte[] sealed, byte[] binding) throws GeneralSecurityException {
    if (key == null || sealed.length <= IV_BYTES + TAG_BITS / 8 || sealed.length > 512) {
      throw new GeneralSecurityException("probe_missing_key_or_invalid_record");
    }
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES));
    cipher.updateAAD(binding);
    byte[] encoded = cipher.doFinal(sealed, IV_BYTES, sealed.length - IV_BYTES);
    try {
      return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(encoded));
    } finally {
      Arrays.fill(encoded, (byte) 0);
    }
  }

  static byte[] agreement(PrivateKey privateKey, PublicKey peer) throws GeneralSecurityException {
    KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
    agreement.init(privateKey);
    agreement.doPhase(peer, true);
    return agreement.generateSecret();
  }

  private OppoQaProbeCrypto() {}
}
