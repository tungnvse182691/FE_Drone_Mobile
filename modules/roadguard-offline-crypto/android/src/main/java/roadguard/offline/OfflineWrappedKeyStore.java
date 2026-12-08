package roadguard.offline;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Pure-JDK AES-256-GCM wrapping and lifecycle classification for software P-256 keys.
 * Used for WRAPPED_SOFTWARE (debug emulator) and KEYSTORE_SIGN_WRAPPED_ECDH (API 28-30 / no Keystore ECDH).
 * No plaintext private key bytes are ever returned or persisted; temporary PKCS#8 arrays are zeroed in finally.
 */
public final class OfflineWrappedKeyStore {
  public static final int SCHEMA_VERSION = 1;

  public static final String PROFILE_HARDWARE_PROTECTED = "HARDWARE_PROTECTED";
  public static final String PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH = "KEYSTORE_SIGN_WRAPPED_ECDH";
  public static final String PROFILE_WRAPPED_SOFTWARE = "WRAPPED_SOFTWARE";
  public static final String PROFILE_UNAVAILABLE = "UNAVAILABLE";

  public static final String STATUS_MISSING = "MISSING";
  public static final String STATUS_READY = "READY";
  public static final String STATUS_PARTIAL_OR_LOST = "PARTIAL_OR_LOST";

  private static final int GCM_IV_BYTES = 12;
  private static final int GCM_TAG_BITS = 128;
  private static final int GCM_TAG_BYTES = GCM_TAG_BITS / 8;

  private OfflineWrappedKeyStore() {}

  public static KeyPair generateSoftwareP256() throws GeneralSecurityException {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
    generator.initialize(new ECGenParameterSpec("secp256r1"));
    return generator.generateKeyPair();
  }

  public static byte[] buildAad(
      int schemaVersion,
      String profile,
      String binding,
      String purpose,
      String signingSpki,
      String agreementSpki) {
    if (schemaVersion != SCHEMA_VERSION
        || isBlank(profile)
        || isBlank(binding)
        || isBlank(purpose)
        || isBlank(signingSpki)
        || isBlank(agreementSpki)) {
      throw new IllegalArgumentException("invalid_wrap_aad_input");
    }
    String canonical =
        "roadguard.offline.wrap.v"
            + schemaVersion
            + '\0'
            + profile
            + '\0'
            + purpose
            + '\0'
            + binding
            + '\0'
            + signingSpki
            + '\0'
            + agreementSpki;
    return canonical.getBytes(StandardCharsets.UTF_8);
  }

  public static byte[] wrapPrivateKey(SecretKey wrappingKey, PrivateKey privateKey, byte[] aad)
      throws GeneralSecurityException {
    if (wrappingKey == null || privateKey == null || aad == null || aad.length == 0) {
      throw new IllegalArgumentException("invalid_wrap_input");
    }
    byte[] encoded = privateKey.getEncoded();
    if (encoded == null || encoded.length == 0) {
      throw new GeneralSecurityException("non_exportable_software_key");
    }
    try {
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, wrappingKey);
      cipher.updateAAD(aad);
      byte[] ciphertextAndTag = cipher.doFinal(encoded);
      byte[] iv = cipher.getIV();
      if (iv == null || iv.length != GCM_IV_BYTES) {
        throw new GeneralSecurityException("unexpected_gcm_iv_length");
      }
      byte[] blob = new byte[GCM_IV_BYTES + ciphertextAndTag.length];
      System.arraycopy(iv, 0, blob, 0, GCM_IV_BYTES);
      System.arraycopy(ciphertextAndTag, 0, blob, GCM_IV_BYTES, ciphertextAndTag.length);
      return blob;
    } finally {
      Arrays.fill(encoded, (byte) 0);
    }
  }

  public static PrivateKey unwrapPrivateKey(SecretKey wrappingKey, byte[] blob, byte[] aad)
      throws GeneralSecurityException {
    if (wrappingKey == null
        || blob == null
        || blob.length <= GCM_IV_BYTES + GCM_TAG_BYTES
        || aad == null
        || aad.length == 0) {
      throw new GeneralSecurityException("invalid_wrapped_key_blob");
    }
    byte[] iv = Arrays.copyOfRange(blob, 0, GCM_IV_BYTES);
    byte[] ciphertextAndTag = Arrays.copyOfRange(blob, GCM_IV_BYTES, blob.length);
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, wrappingKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
    cipher.updateAAD(aad);
    byte[] plaintext = cipher.doFinal(ciphertextAndTag);
    try {
      return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(plaintext));
    } finally {
      Arrays.fill(plaintext, (byte) 0);
    }
  }

  public static String classifyKeysetState(
      boolean started,
      boolean hasProfile,
      boolean allArtifactsPresent,
      boolean anyArtifactPresent) {
    if (!started && !hasProfile && !anyArtifactPresent) {
      return STATUS_MISSING;
    }
    if (started && hasProfile && allArtifactsPresent) {
      return STATUS_READY;
    }
    return STATUS_PARTIAL_OR_LOST;
  }

  public static boolean shouldCreateKeys(
      boolean started,
      boolean hasProfile,
      boolean allArtifactsPresent,
      boolean anyArtifactPresent)
      throws GeneralSecurityException {
    String state =
        classifyKeysetState(started, hasProfile, allArtifactsPresent, anyArtifactPresent);
    if (STATUS_MISSING.equals(state)) {
      return true;
    }
    if (STATUS_READY.equals(state)) {
      return false;
    }
    throw new GeneralSecurityException("KEY_LOSS_RECOVERY_REQUIRED");
  }

  private static boolean isBlank(String value) {
    return value == null || value.trim().isEmpty();
  }
}
