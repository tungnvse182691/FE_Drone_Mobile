package roadguard.offline;

import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * Pure JVM tests for OfflineWrappedKeyStore, StrictP256, and HandoverPrimitives.
 * Verifies AES-256-GCM wrapping, AAD tamper rejection, lifecycle classification,
 * independent ECDSA/ECDH keys, P1363 signatures, and ECDH parity.
 */
public final class OfflineWrappedKeyStoreTest {
  public static void main(String[] args) throws Exception {
    KeyGenerator kg = KeyGenerator.getInstance("AES");
    kg.init(256);
    SecretKey wrapKey = kg.generateKey();
    SecretKey wrongWrapKey = kg.generateKey();

    KeyPair signPair = OfflineWrappedKeyStore.generateSoftwareP256();
    KeyPair agreePair = OfflineWrappedKeyStore.generateSoftwareP256();
    String signSpki = Base64.getEncoder().encodeToString(signPair.getPublic().getEncoded());
    String agreeSpki = Base64.getEncoder().encodeToString(agreePair.getPublic().getEncoded());
    if (signSpki.equals(agreeSpki)) {
      throw new AssertionError("signing and agreement keys must be distinct");
    }

    String binding = "[\"11111111-1111-4111-8111-111111111111\",\"https://roadguardsystem.tail79aea8.ts.net/api/v1\",\"REPAIR_CREW\",\"22222222-2222-4222-8222-222222222222\"]";
    byte[] signAad = OfflineWrappedKeyStore.buildAad(
        OfflineWrappedKeyStore.SCHEMA_VERSION,
        OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
        binding,
        "sign",
        signSpki,
        agreeSpki);
    byte[] agreeAad = OfflineWrappedKeyStore.buildAad(
        OfflineWrappedKeyStore.SCHEMA_VERSION,
        OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
        binding,
        "agree",
        signSpki,
        agreeSpki);

    // 1. Fresh IV per wrap + roundtrip unwrap
    byte[] wrappedSign1 = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, signPair.getPrivate(), signAad);
    byte[] wrappedSign2 = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, signPair.getPrivate(), signAad);
    if (Arrays.equals(Arrays.copyOf(wrappedSign1, 12), Arrays.copyOf(wrappedSign2, 12))) {
      throw new AssertionError("wrap must use fresh random 12-byte IV");
    }
    byte[] wrappedAgree = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, agreePair.getPrivate(), agreeAad);

    PrivateKey unwrappedSign = OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedSign1, signAad);
    PrivateKey unwrappedAgree = OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedAgree, agreeAad);

    // 2. Tamper rejections: ciphertext byte flip, IV flip, wrong AAD purpose/profile/binding, wrong wrap key
    byte[] tamperedCt = Arrays.copyOf(wrappedSign1, wrappedSign1.length);
    tamperedCt[tamperedCt.length - 1] ^= 0x01;
    expectFail(() -> OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, tamperedCt, signAad), "tampered_tag");

    byte[] tamperedIv = Arrays.copyOf(wrappedSign1, wrappedSign1.length);
    tamperedIv[0] ^= 0x80;
    expectFail(() -> OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, tamperedIv, signAad), "tampered_iv");

    expectFail(() -> OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedSign1, agreeAad), "wrong_aad_purpose");

    byte[] wrongProfileAad = OfflineWrappedKeyStore.buildAad(
        OfflineWrappedKeyStore.SCHEMA_VERSION,
        OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH,
        binding,
        "sign",
        signSpki,
        agreeSpki);
    expectFail(() -> OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedSign1, wrongProfileAad), "wrong_aad_profile");

    expectFail(() -> OfflineWrappedKeyStore.unwrapPrivateKey(wrongWrapKey, wrappedSign1, signAad), "wrong_wrap_key");

    // 3. Lifecycle classification (MISSING / READY / PARTIAL_OR_LOST)
    assertEq(OfflineWrappedKeyStore.STATUS_MISSING,
        OfflineWrappedKeyStore.classifyKeysetState(false, false, false, false));
    assertEq(OfflineWrappedKeyStore.STATUS_READY,
        OfflineWrappedKeyStore.classifyKeysetState(true, true, true, true));
    assertEq(OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST,
        OfflineWrappedKeyStore.classifyKeysetState(true, true, false, true));
    assertEq(OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST,
        OfflineWrappedKeyStore.classifyKeysetState(true, true, false, false));
    assertEq(OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST,
        OfflineWrappedKeyStore.classifyKeysetState(false, false, false, true));
    if (!OfflineWrappedKeyStore.shouldCreateKeys(false, false, false, false)) {
      throw new AssertionError("missing keyset should allow creation");
    }
    if (OfflineWrappedKeyStore.shouldCreateKeys(true, true, true, true)) {
      throw new AssertionError("ready keyset must not recreate");
    }
    expectFail(() -> OfflineWrappedKeyStore.shouldCreateKeys(true, true, false, true), "partial_keyset");

    // 4. Sign manifest with unwrapped software key -> strict 64-byte P1363
    String manifest = args.length > 0 ? args[0] : "roadguard-wrapped-software-manifest-v1";
    byte[] signature = StrictP256.sign(unwrappedSign, manifest);
    if (signature.length != 64) {
      throw new AssertionError("expected 64-byte P1363 signature");
    }
    String sigB64 = Base64.getEncoder().encodeToString(signature);
    if (!StrictP256.verify(signSpki, manifest, sigB64)) {
      throw new AssertionError("signature verification failed");
    }
    if (StrictP256.verify(signSpki, manifest + "!", sigB64)) {
      throw new AssertionError("tampered manifest must not verify");
    }
    if (StrictP256.verify(agreeSpki, manifest, sigB64)) {
      throw new AssertionError("agreement key must not verify signing signature");
    }

    // 5. ECDH parity with peer key using HandoverPrimitives
    KeyPair peer = OfflineWrappedKeyStore.generateSoftwareP256();
    String peerSpki = Base64.getEncoder().encodeToString(peer.getPublic().getEncoded());
    byte[] s1 = HandoverPrimitives.rawAgreement(unwrappedAgree, peerSpki);
    byte[] s2 = HandoverPrimitives.rawAgreement(peer.getPrivate(), agreeSpki);
    try {
      if (!MessageDigest.isEqual(s1, s2)) {
        throw new AssertionError("ECDH shared secret mismatch");
      }
    } finally {
      Arrays.fill(s1, (byte) 0);
      Arrays.fill(s2, (byte) 0);
    }

    // Print verifiable public outputs for Node/.NET oracle check
    System.out.println("PASS");
    System.out.println(signSpki);
    System.out.println(agreeSpki);
    System.out.println(sigB64);
  }

  private interface Throwing {
    void run() throws Exception;
  }

  private static void expectFail(Throwing action, String label) {
    try {
      action.run();
    } catch (GeneralSecurityException | IllegalArgumentException expected) {
      return;
    } catch (Exception other) {
      throw new AssertionError("unexpected exception for " + label + ": " + other);
    }
    throw new AssertionError("expected failure for " + label);
  }

  private static void assertEq(String expected, String actual) {
    if (!expected.equals(actual)) {
      throw new AssertionError("expected " + expected + " but got " + actual);
    }
  }
}
