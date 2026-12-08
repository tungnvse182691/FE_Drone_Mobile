package roadguard.offline

import android.content.Context
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.security.*
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import org.json.JSONArray

/**
 * Keys are never exported in plaintext. Creation is explicit; capability() is strictly read-only
 * and missing/partial keys never silently regenerate or downgrade during signing.
 */
class RoadguardOfflineCryptoModule : Module() {
  private companion object {
    const val LIFECYCLE_PREFS = "roadguard.offline.key-lifecycle"
    const val WRAPPED_DIR = "roadguard-offline-keys"
    val HARDWARE_LEVELS = setOf("STRONGBOX", "TRUSTED_ENVIRONMENT")
  }

  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun requireContext(): Context = appContext.reactContext ?: error("native_context_missing")

  private fun lifecyclePrefs(): SharedPreferences =
    requireContext().getSharedPreferences(LIFECYCLE_PREFS, Context.MODE_PRIVATE)

  private fun qaEnabled(): Boolean {
    val context = appContext.reactContext ?: return false
    return context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 &&
      (Build.FINGERPRINT.startsWith("generic") ||
        Build.FINGERPRINT.startsWith("google/sdk_gphone") ||
        Build.MODEL.contains("Emulator") ||
        Build.MODEL.contains("sdk_gphone"))
  }

  private fun bindingHash(binding: String, qa: Boolean = false): String {
    val a = JSONArray(binding)
    require(a.length() == 4 && a.getString(2) == "REPAIR_CREW")
    require(UUID.fromString(a.getString(0)).toString() == a.getString(0))
    require(UUID.fromString(a.getString(3)).toString() == a.getString(3))
    val uri = java.net.URI(a.getString(1))
    require(uri.scheme in listOf("http", "https") && uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null)
    if (qa) {
      check(
        qaEnabled() &&
          uri.scheme == "http" &&
          uri.host in listOf("127.0.0.1", "localhost", "10.0.2.2") &&
          uri.port == 18181 &&
          uri.path == "/api/v1"
      ) { "QA_SANDBOX_REQUIRED" }
    }
    return MessageDigest.getInstance("SHA-256")
      .digest(binding.toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(it) }
  }

  private fun prefix(binding: String, qa: Boolean = false): String =
    (if (qa) "roadguard.offline.qa.v1." else "roadguard.offline.v1.") + bindingHash(binding, qa)

  private fun wrappedKeyFile(hash: String, purpose: String): File {
    require(hash.matches(Regex("^[a-f0-9]{64}$")))
    require(purpose == "sign" || purpose == "agree")
    val base = File(requireContext().noBackupFilesDir, WRAPPED_DIR)
    if (!base.exists()) check(base.mkdirs()) { "wrapped_key_dir_create_failed" }
    val canonicalBase = base.canonicalFile
    val target = File(canonicalBase, "$hash.$purpose.wrap")
    check(target.canonicalFile.parentFile == canonicalBase) { "wrapped_key_path_invalid" }
    return target
  }

  private fun writeAtomic(target: File, data: ByteArray) {
    val parent = target.parentFile ?: error("wrapped_key_parent_missing")
    val tmp = File(parent, "${target.name}.tmp")
    FileOutputStream(tmp).use { out ->
      out.write(data)
      out.flush()
      out.fd.sync()
    }
    if (target.exists() && !target.delete()) {
      tmp.delete()
      error("wrapped_key_replace_failed")
    }
    if (!tmp.renameTo(target)) {
      tmp.delete()
      error("wrapped_key_commit_failed")
    }
  }

  private fun ecKeyLevel(ks: KeyStore, alias: String): String {
    val key = ks.getKey(alias, null) as? PrivateKey ?: return "MISSING"
    if (key.encoded != null) return "EXPORTABLE_INVALID"
    val info = KeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java)
    return keyInfoLevel(info)
  }

  private fun wrapKeyLevel(ks: KeyStore, alias: String): String {
    val key = ks.getKey(alias, null) as? SecretKey ?: return "MISSING"
    if (key.encoded != null) return "EXPORTABLE_INVALID"
    val info = SecretKeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java) as KeyInfo
    return keyInfoLevel(info)
  }

  private fun keyInfoLevel(info: KeyInfo): String {
    return if (Build.VERSION.SDK_INT >= 31) {
      when (info.securityLevel) {
        KeyProperties.SECURITY_LEVEL_STRONGBOX -> "STRONGBOX"
        KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "TRUSTED_ENVIRONMENT"
        KeyProperties.SECURITY_LEVEL_SOFTWARE -> "SOFTWARE"
        else -> "UNKNOWN"
      }
    } else if (info.isInsideSecureHardware) {
      "HARDWARE_UNSPECIFIED"
    } else {
      "SOFTWARE"
    }
  }

  private fun targetProfileForFreshDevice(): String {
    if (Build.VERSION.SDK_INT < 28) return OfflineWrappedKeyStore.PROFILE_UNAVAILABLE
    if (qaEnabled()) return OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE
    if (Build.VERSION.SDK_INT < 31) return OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH
    return OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED
  }

  private fun qaCapability(binding: String): Map<String, Any> {
    val p = prefix(binding, true)
    val ks = store()
    val signing = ecKeyLevel(ks, "$p.sign")
    val agreement = ecKeyLevel(ks, "$p.agree")
    val allowed = setOf("SOFTWARE", "STRONGBOX", "TRUSTED_ENVIRONMENT")
    val signOk = Build.VERSION.SDK_INT >= 31 && signing in allowed
    val agreeOk = Build.VERSION.SDK_INT >= 31 && agreement in allowed
    val bothMissing = signing == "MISSING" && agreement == "MISSING"
    val keysetStatus = when {
      signOk && agreeOk -> OfflineWrappedKeyStore.STATUS_READY
      bothMissing && !lifecyclePrefs().getBoolean(p, false) -> OfflineWrappedKeyStore.STATUS_MISSING
      else -> OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST
    }
    return mapOf(
      "available" to true,
      "apiLevel" to Build.VERSION.SDK_INT,
      "securityProfile" to if (Build.VERSION.SDK_INT >= 31) OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE else OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
      "canProvision" to (Build.VERSION.SDK_INT >= 31 && keysetStatus == OfflineWrappedKeyStore.STATUS_MISSING),
      "existingKeysUsable" to (signOk && agreeOk),
      "signingUsable" to signOk,
      "agreementUsable" to agreeOk,
      "storageUsable" to (Build.VERSION.SDK_INT >= 31),
      "keysetStatus" to keysetStatus,
      "securityLevel" to mapOf("signing" to signing, "agreement" to agreement, "wrapping" to "NONE"),
      "reason" to if (Build.VERSION.SDK_INT < 31) "NATIVE_UNSUPPORTED_API" else if (!signOk || !agreeOk) "BLOCKED_NATIVE_KEY_OR_HARDWARE" else "QA_SOFTWARE_NOT_PRODUCTION"
    )
  }

  private data class KeysetInspection(
    val profile: String,
    val keysetStatus: String,
    val signingLevel: String,
    val agreementLevel: String,
    val wrappingLevel: String,
    val signingUsable: Boolean,
    val agreementUsable: Boolean,
    val storageUsable: Boolean,
    val canProvision: Boolean,
    val reason: String,
    val signSpki: String?,
    val agreeSpki: String?
  )

  private fun inspectKeyset(binding: String): KeysetInspection {
    val hash = bindingHash(binding, false)
    val p = "roadguard.offline.v1.$hash"
    if (Build.VERSION.SDK_INT < 28) {
      return KeysetInspection(
        profile = OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
        keysetStatus = OfflineWrappedKeyStore.STATUS_MISSING,
        signingLevel = "UNSUPPORTED",
        agreementLevel = "UNSUPPORTED",
        wrappingLevel = "UNSUPPORTED",
        signingUsable = false,
        agreementUsable = false,
        storageUsable = false,
        canProvision = false,
        reason = "ANDROID_API_UNSUPPORTED",
        signSpki = null,
        agreeSpki = null
      )
    }

    val ks = store()
    val prefs = lifecyclePrefs()
    val started = prefs.getBoolean(p, false)
    val storedProfile = prefs.getString("$p.profile", null)
    val storedSignSpki = prefs.getString("$p.signSpki", null)
    val storedAgreeSpki = prefs.getString("$p.agreeSpki", null)

    val ksSignExists = ks.containsAlias("$p.sign")
    val ksAgreeExists = ks.containsAlias("$p.agree")
    val ksWrapExists = ks.containsAlias("$p.wrap")
    val signWrapFile = wrappedKeyFile(hash, "sign")
    val agreeWrapFile = wrappedKeyFile(hash, "agree")
    val signFileExists = signWrapFile.isFile && signWrapFile.length() > 28
    val agreeFileExists = agreeWrapFile.isFile && agreeWrapFile.length() > 28

    // Legacy compatibility: existing pre-profile HARDWARE_PROTECTED aliases on API 31+.
    val effectiveProfile = when {
      storedProfile != null -> storedProfile
      ksSignExists || ksAgreeExists -> OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED
      else -> null
    }

    val anyArtifact = ksSignExists || ksAgreeExists || ksWrapExists || signFileExists || agreeFileExists || storedSignSpki != null || storedAgreeSpki != null

    if (effectiveProfile == null) {
      if (started || anyArtifact) {
        return KeysetInspection(
          profile = OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
          keysetStatus = OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST,
          signingLevel = "MISSING",
          agreementLevel = "MISSING",
          wrappingLevel = "MISSING",
          signingUsable = false,
          agreementUsable = false,
          storageUsable = false,
          canProvision = false,
          reason = "KEY_LOSS_RECOVERY_REQUIRED",
          signSpki = null,
          agreeSpki = null
        )
      }
      val target = targetProfileForFreshDevice()
      return KeysetInspection(
        profile = target,
        keysetStatus = OfflineWrappedKeyStore.STATUS_MISSING,
        signingLevel = "MISSING",
        agreementLevel = "MISSING",
        wrappingLevel = "MISSING",
        signingUsable = false,
        agreementUsable = false,
        storageUsable = target != OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
        canProvision = target != OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
        reason = if (target == OfflineWrappedKeyStore.PROFILE_UNAVAILABLE) "ANDROID_API_UNSUPPORTED" else "KEYS_NOT_PROVISIONED",
        signSpki = null,
        agreeSpki = null
      )
    }

    return when (effectiveProfile) {
      OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED -> {
        val signingLevel = ecKeyLevel(ks, "$p.sign")
        val agreementLevel = ecKeyLevel(ks, "$p.agree")
        val allPresent = ksSignExists && ksAgreeExists
        val state = OfflineWrappedKeyStore.classifyKeysetState(started || allPresent, true, allPresent, anyArtifact)
        val signOk = state == OfflineWrappedKeyStore.STATUS_READY && Build.VERSION.SDK_INT >= 31 && signingLevel in HARDWARE_LEVELS
        val agreeOk = state == OfflineWrappedKeyStore.STATUS_READY && Build.VERSION.SDK_INT >= 31 && agreementLevel in HARDWARE_LEVELS
        val signSpki = if (ksSignExists) Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded) else null
        val agreeSpki = if (ksAgreeExists) Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded) else null
        KeysetInspection(
          profile = OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED,
          keysetStatus = state,
          signingLevel = signingLevel,
          agreementLevel = agreementLevel,
          wrappingLevel = "NONE",
          signingUsable = signOk,
          agreementUsable = agreeOk,
          storageUsable = signOk && agreeOk,
          canProvision = false,
          reason = when {
            state == OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST -> "KEY_LOSS_RECOVERY_REQUIRED"
            signOk && agreeOk -> "HARDWARE_PROTECTED_READY"
            else -> "BLOCKED_NATIVE_KEY_OR_HARDWARE"
          },
          signSpki = signSpki,
          agreeSpki = agreeSpki
        )
      }

      OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH -> {
        val signingLevel = ecKeyLevel(ks, "$p.sign")
        val wrappingLevel = wrapKeyLevel(ks, "$p.wrap")
        val allPresent = ksSignExists && ksWrapExists && agreeFileExists && !storedAgreeSpki.isNullOrBlank()
        val state = OfflineWrappedKeyStore.classifyKeysetState(started, true, allPresent, anyArtifact)
        val signSpki = if (ksSignExists) Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded) else null
        val keysDistinct = signSpki != null && storedAgreeSpki != null && signSpki != storedAgreeSpki
        val signOk = state == OfflineWrappedKeyStore.STATUS_READY && signingLevel !in setOf("MISSING", "EXPORTABLE_INVALID", "UNKNOWN") && keysDistinct
        val agreeOk = state == OfflineWrappedKeyStore.STATUS_READY && wrappingLevel !in setOf("MISSING", "EXPORTABLE_INVALID", "UNKNOWN") && agreeFileExists && keysDistinct
        KeysetInspection(
          profile = OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH,
          keysetStatus = state,
          signingLevel = signingLevel,
          agreementLevel = if (agreeOk) "SOFTWARE_WRAPPED_AES_GCM" else "MISSING",
          wrappingLevel = wrappingLevel,
          signingUsable = signOk,
          agreementUsable = agreeOk,
          storageUsable = signOk && agreeOk,
          canProvision = false,
          reason = when {
            state == OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST -> "KEY_LOSS_RECOVERY_REQUIRED"
            signOk && agreeOk -> "KEYSTORE_SIGN_WRAPPED_ECDH_READY"
            else -> "BLOCKED_NATIVE_KEY_OR_HARDWARE"
          },
          signSpki = signSpki,
          agreeSpki = storedAgreeSpki
        )
      }

      OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE -> {
        val wrappingLevel = wrapKeyLevel(ks, "$p.wrap")
        val allPresent = ksWrapExists && signFileExists && agreeFileExists && !storedSignSpki.isNullOrBlank() && !storedAgreeSpki.isNullOrBlank()
        val state = OfflineWrappedKeyStore.classifyKeysetState(started, true, allPresent, anyArtifact)
        val keysDistinct = storedSignSpki != null && storedAgreeSpki != null && storedSignSpki != storedAgreeSpki
        val runtimeAllowed = qaEnabled()
        val wrapOk = wrappingLevel !in setOf("MISSING", "EXPORTABLE_INVALID", "UNKNOWN")
        val usable = runtimeAllowed && state == OfflineWrappedKeyStore.STATUS_READY && wrapOk && keysDistinct
        KeysetInspection(
          profile = OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
          keysetStatus = state,
          signingLevel = if (signFileExists) "SOFTWARE_WRAPPED_AES_GCM" else "MISSING",
          agreementLevel = if (agreeFileExists) "SOFTWARE_WRAPPED_AES_GCM" else "MISSING",
          wrappingLevel = wrappingLevel,
          signingUsable = usable,
          agreementUsable = usable,
          storageUsable = wrapOk && state == OfflineWrappedKeyStore.STATUS_READY,
          canProvision = false,
          reason = when {
            !runtimeAllowed -> "WRAPPED_SOFTWARE_NOT_ALLOWED"
            state == OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST -> "KEY_LOSS_RECOVERY_REQUIRED"
            usable -> "WRAPPED_SOFTWARE_READY"
            else -> "BLOCKED_NATIVE_KEY_OR_HARDWARE"
          },
          signSpki = storedSignSpki,
          agreeSpki = storedAgreeSpki
        )
      }

      else -> KeysetInspection(
        profile = OfflineWrappedKeyStore.PROFILE_UNAVAILABLE,
        keysetStatus = OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST,
        signingLevel = "UNKNOWN",
        agreementLevel = "UNKNOWN",
        wrappingLevel = "UNKNOWN",
        signingUsable = false,
        agreementUsable = false,
        storageUsable = false,
        canProvision = false,
        reason = "KEY_LOSS_RECOVERY_REQUIRED",
        signSpki = null,
        agreeSpki = null
      )
    }
  }

  private fun capability(binding: String): Map<String, Any> {
    val inspected = inspectKeyset(binding)
    val existingUsable = inspected.signingUsable && inspected.agreementUsable
    return mapOf(
      "available" to true,
      "apiLevel" to Build.VERSION.SDK_INT,
      "securityProfile" to inspected.profile,
      "canProvision" to inspected.canProvision,
      "existingKeysUsable" to existingUsable,
      "signingUsable" to inspected.signingUsable,
      "agreementUsable" to inspected.agreementUsable,
      "storageUsable" to inspected.storageUsable,
      "keysetStatus" to inspected.keysetStatus,
      "securityLevel" to mapOf(
        "signing" to inspected.signingLevel,
        "agreement" to inspected.agreementLevel,
        "wrapping" to inspected.wrappingLevel
      ),
      "reason" to inspected.reason
    )
  }

  private fun usable(binding: String): String {
    val inspected = inspectKeyset(binding)
    check(inspected.keysetStatus != OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST) { "KEY_LOSS_RECOVERY_REQUIRED" }
    check(inspected.signingUsable && inspected.agreementUsable) { "BLOCKED_NATIVE" }
    return prefix(binding, false)
  }

  private fun qaUsable(binding: String): String {
    val p = prefix(binding, true)
    val c = qaCapability(binding)
    check(c["signingUsable"] == true && c["agreementUsable"] == true) { "BLOCKED_QA_NATIVE" }
    return p
  }

  private fun generateAesWrappingKey(alias: String): SecretKey {
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      alias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .setRandomizedEncryptionRequired(true)
      .build()
    generator.init(spec)
    val key = generator.generateKey()
    check(key.encoded == null) { "wrapping_key_exportable" }
    return key
  }

  private fun generateKeystoreSigningKey(alias: String): KeyPair {
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
      .build()
    generator.initialize(spec)
    val pair = generator.generateKeyPair()
    check(pair.private.encoded == null) { "signing_key_exportable" }
    return pair
  }

  private fun generateKeystoreAgreementKeyApi31(alias: String): KeyPair {
    check(Build.VERSION.SDK_INT >= 31) { "ANDROID_API_UNSUPPORTED" }
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_AGREE_KEY)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .build()
    generator.initialize(spec)
    val pair = generator.generateKeyPair()
    check(pair.private.encoded == null) { "agreement_key_exportable" }
    return pair
  }

  private fun createQaKeys(binding: String): Map<String, Any> {
    check(Build.VERSION.SDK_INT >= 31) { "NATIVE_UNSUPPORTED_API" }
    val p = prefix(binding, true)
    synchronized(this@RoadguardOfflineCryptoModule) {
      val ks = store()
      val signExists = ks.containsAlias("$p.sign")
      val agreeExists = ks.containsAlias("$p.agree")
      check(signExists == agreeExists) { "KEY_LOSS_RECOVERY_REQUIRED" }
      val lifecycle = lifecyclePrefs()
      check(signExists || !lifecycle.getBoolean(p, false)) { "KEY_LOSS_RECOVERY_REQUIRED" }
      if (!signExists) {
        check(lifecycle.edit().putBoolean(p, true).commit()) { "key_lifecycle_persistence_failed" }
        generateKeystoreSigningKey("$p.sign")
        generateKeystoreAgreementKeyApi31("$p.agree")
      }
      return qaCapability(binding)
    }
  }

  private fun createKeys(binding: String): Map<String, Any> {
    check(Build.VERSION.SDK_INT >= 28) { "ANDROID_API_UNSUPPORTED" }
    val hash = bindingHash(binding, false)
    val p = "roadguard.offline.v1.$hash"
    synchronized(this@RoadguardOfflineCryptoModule) {
      val inspected = inspectKeyset(binding)
      if (inspected.keysetStatus == OfflineWrappedKeyStore.STATUS_READY) {
        return capability(binding)
      }
      if (inspected.keysetStatus == OfflineWrappedKeyStore.STATUS_PARTIAL_OR_LOST) {
        error("KEY_LOSS_RECOVERY_REQUIRED")
      }
      val lifecycle = lifecyclePrefs()
      val target = targetProfileForFreshDevice()
      check(target != OfflineWrappedKeyStore.PROFILE_UNAVAILABLE) { "ANDROID_API_UNSUPPORTED" }

      when (target) {
        OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE -> {
          check(qaEnabled()) { "WRAPPED_SOFTWARE_NOT_ALLOWED" }
          check(
            lifecycle.edit()
              .putBoolean(p, true)
              .putString("$p.profile", OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE)
              .putInt("$p.schema", OfflineWrappedKeyStore.SCHEMA_VERSION)
              .commit()
          ) { "key_lifecycle_persistence_failed" }
          val wrapKey = generateAesWrappingKey("$p.wrap")
          val signPair = OfflineWrappedKeyStore.generateSoftwareP256()
          val agreePair = OfflineWrappedKeyStore.generateSoftwareP256()
          val signSpki = Base64.getEncoder().encodeToString(signPair.public.encoded)
          val agreeSpki = Base64.getEncoder().encodeToString(agreePair.public.encoded)
          check(signSpki != agreeSpki) { "duplicate_keypair_generated" }
          StrictP256.publicKey(signSpki)
          StrictP256.publicKey(agreeSpki)
          val signAad = OfflineWrappedKeyStore.buildAad(
            OfflineWrappedKeyStore.SCHEMA_VERSION,
            OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
            binding,
            "sign",
            signSpki,
            agreeSpki
          )
          val agreeAad = OfflineWrappedKeyStore.buildAad(
            OfflineWrappedKeyStore.SCHEMA_VERSION,
            OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
            binding,
            "agree",
            signSpki,
            agreeSpki
          )
          val wrappedSign = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, signPair.private, signAad)
          val wrappedAgree = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, agreePair.private, agreeAad)
          writeAtomic(wrappedKeyFile(hash, "sign"), wrappedSign)
          writeAtomic(wrappedKeyFile(hash, "agree"), wrappedAgree)
          check(
            lifecycle.edit()
              .putString("$p.signSpki", signSpki)
              .putString("$p.agreeSpki", agreeSpki)
              .commit()
          ) { "key_metadata_persistence_failed" }
        }

        OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH -> {
          check(
            lifecycle.edit()
              .putBoolean(p, true)
              .putString("$p.profile", OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH)
              .putInt("$p.schema", OfflineWrappedKeyStore.SCHEMA_VERSION)
              .commit()
          ) { "key_lifecycle_persistence_failed" }
          val signPair = generateKeystoreSigningKey("$p.sign")
          val wrapKey = generateAesWrappingKey("$p.wrap")
          val agreePair = OfflineWrappedKeyStore.generateSoftwareP256()
          val signSpki = Base64.getEncoder().encodeToString(signPair.public.encoded)
          val agreeSpki = Base64.getEncoder().encodeToString(agreePair.public.encoded)
          check(signSpki != agreeSpki) { "duplicate_keypair_generated" }
          StrictP256.publicKey(signSpki)
          StrictP256.publicKey(agreeSpki)
          val agreeAad = OfflineWrappedKeyStore.buildAad(
            OfflineWrappedKeyStore.SCHEMA_VERSION,
            OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH,
            binding,
            "agree",
            signSpki,
            agreeSpki
          )
          val wrappedAgree = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, agreePair.private, agreeAad)
          writeAtomic(wrappedKeyFile(hash, "agree"), wrappedAgree)
          check(
            lifecycle.edit()
              .putString("$p.signSpki", signSpki)
              .putString("$p.agreeSpki", agreeSpki)
              .commit()
          ) { "key_metadata_persistence_failed" }
        }

        OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED -> {
          check(Build.VERSION.SDK_INT >= 31) { "ANDROID_API_UNSUPPORTED" }
          check(
            lifecycle.edit()
              .putBoolean(p, true)
              .putInt("$p.schema", OfflineWrappedKeyStore.SCHEMA_VERSION)
              .commit()
          ) { "key_lifecycle_persistence_failed" }
          val signPair = generateKeystoreSigningKey("$p.sign")
          val signSpki = Base64.getEncoder().encodeToString(signPair.public.encoded)
          val ks = store()
          val signLevel = ecKeyLevel(ks, "$p.sign")
          var hardwareAgreeOk = false
          try {
            generateKeystoreAgreementKeyApi31("$p.agree")
            val agreeLevel = ecKeyLevel(store(), "$p.agree")
            hardwareAgreeOk = signLevel in HARDWARE_LEVELS && agreeLevel in HARDWARE_LEVELS
          } catch (_: Exception) {
            hardwareAgreeOk = false
          }
          if (hardwareAgreeOk) {
            check(
              lifecycle.edit()
                .putString("$p.profile", OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED)
                .commit()
            ) { "key_metadata_persistence_failed" }
          } else {
            val cleanupStore = store()
            if (cleanupStore.containsAlias("$p.agree")) {
              cleanupStore.deleteEntry("$p.agree")
            }
            val wrapKey = generateAesWrappingKey("$p.wrap")
            val agreePair = OfflineWrappedKeyStore.generateSoftwareP256()
            val agreeSpki = Base64.getEncoder().encodeToString(agreePair.public.encoded)
            check(signSpki != agreeSpki) { "duplicate_keypair_generated" }
            StrictP256.publicKey(signSpki)
            StrictP256.publicKey(agreeSpki)
            val agreeAad = OfflineWrappedKeyStore.buildAad(
              OfflineWrappedKeyStore.SCHEMA_VERSION,
              OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH,
              binding,
              "agree",
              signSpki,
              agreeSpki
            )
            val wrappedAgree = OfflineWrappedKeyStore.wrapPrivateKey(wrapKey, agreePair.private, agreeAad)
            writeAtomic(wrappedKeyFile(hash, "agree"), wrappedAgree)
            check(
              lifecycle.edit()
                .putString("$p.profile", OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH)
                .putString("$p.signSpki", signSpki)
                .putString("$p.agreeSpki", agreeSpki)
                .commit()
            ) { "key_metadata_persistence_failed" }
          }
        }
      }
      return capability(binding)
    }
  }

  private fun <T> withSigningKey(p: String, binding: String, block: (PrivateKey, String) -> T): T {
    if (p.startsWith("roadguard.offline.qa.v1.")) {
      val ks = store()
      val key = ks.getKey("$p.sign", null) as PrivateKey
      val spki = Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded)
      return block(key, spki)
    }
    val inspected = inspectKeyset(binding)
    check(inspected.signingUsable && inspected.agreementUsable) { "BLOCKED_NATIVE" }
    val signSpki = inspected.signSpki ?: error("signing_public_key_missing")
    val agreeSpki = inspected.agreeSpki ?: error("agreement_public_key_missing")
    return when (inspected.profile) {
      OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED,
      OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH -> {
        val ks = store()
        val key = ks.getKey("$p.sign", null) as PrivateKey
        block(key, signSpki)
      }
      OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE -> {
        val hash = p.removePrefix("roadguard.offline.v1.")
        val ks = store()
        val wrapKey = ks.getKey("$p.wrap", null) as SecretKey
        val aad = OfflineWrappedKeyStore.buildAad(
          OfflineWrappedKeyStore.SCHEMA_VERSION,
          OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE,
          binding,
          "sign",
          signSpki,
          agreeSpki
        )
        val privateKey = OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedKeyFile(hash, "sign").readBytes(), aad)
        try {
          block(privateKey, signSpki)
        } finally {
          try { privateKey.destroy() } catch (_: Exception) {}
        }
      }
      else -> error("BLOCKED_NATIVE")
    }
  }

  private fun <T> withAgreementKey(p: String, binding: String, block: (PrivateKey, String) -> T): T {
    if (p.startsWith("roadguard.offline.qa.v1.")) {
      val ks = store()
      val key = ks.getKey("$p.agree", null) as PrivateKey
      val spki = Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded)
      return block(key, spki)
    }
    val inspected = inspectKeyset(binding)
    check(inspected.signingUsable && inspected.agreementUsable) { "BLOCKED_NATIVE" }
    val signSpki = inspected.signSpki ?: error("signing_public_key_missing")
    val agreeSpki = inspected.agreeSpki ?: error("agreement_public_key_missing")
    return when (inspected.profile) {
      OfflineWrappedKeyStore.PROFILE_HARDWARE_PROTECTED -> {
        val ks = store()
        val key = ks.getKey("$p.agree", null) as PrivateKey
        block(key, agreeSpki)
      }
      OfflineWrappedKeyStore.PROFILE_KEYSTORE_SIGN_WRAPPED_ECDH,
      OfflineWrappedKeyStore.PROFILE_WRAPPED_SOFTWARE -> {
        val hash = p.removePrefix("roadguard.offline.v1.")
        val ks = store()
        val wrapKey = ks.getKey("$p.wrap", null) as SecretKey
        val aad = OfflineWrappedKeyStore.buildAad(
          OfflineWrappedKeyStore.SCHEMA_VERSION,
          inspected.profile,
          binding,
          "agree",
          signSpki,
          agreeSpki
        )
        val privateKey = OfflineWrappedKeyStore.unwrapPrivateKey(wrapKey, wrappedKeyFile(hash, "agree").readBytes(), aad)
        try {
          block(privateKey, agreeSpki)
        } finally {
          try { privateKey.destroy() } catch (_: Exception) {}
        }
      }
      else -> error("BLOCKED_NATIVE")
    }
  }

  private fun sealWithPrefix(p: String, binding: String, request: String): String {
    val identity = JSONArray(binding)
    return withSigningKey(p, binding) { signingKey, signingSpki ->
      HandoverPackageJson.seal(request, signingKey, signingSpki, identity.getString(0), identity.getString(3))
    }
  }

  private fun openWithPrefix(p: String, binding: String, envelope: String, trustedSender: String): String {
    val identity = JSONArray(binding)
    return withAgreementKey(p, binding) { agreementKey, agreementSpki ->
      HandoverPackageJson.open(envelope, agreementKey, agreementSpki, identity.getString(0), identity.getString(3), trustedSender)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RoadguardOfflineCrypto")
    Constant("qaSoftwareEnabled") { qaEnabled() }
    AsyncFunction("monotonicClockSample") {
      val elapsed = SystemClock.elapsedRealtime()
      val resolver = appContext.reactContext?.contentResolver
      val bootCount = try {
        resolver?.let { Settings.Global.getInt(it, Settings.Global.BOOT_COUNT, -1) }?.takeIf { it >= 0 }
      } catch (_: SecurityException) {
        null
      }
      mapOf(
        "milliseconds" to elapsed,
        "continuityKind" to if (bootCount == null) "UNAVAILABLE" else "ANDROID_BOOT_COUNT",
        "continuityValue" to bootCount?.toString()
      )
    }
    AsyncFunction("qaCapability") { binding: String -> qaCapability(binding) }
    AsyncFunction("qaCreateKeys") { binding: String -> createQaKeys(binding) }
    AsyncFunction("qaPublicKeys") { binding: String ->
      val p = qaUsable(binding)
      val ks = store()
      mapOf(
        "signingPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded),
        "encryptionPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded)
      )
    }
    AsyncFunction("qaSignManifest") { binding: String, manifest: String ->
      val p = qaUsable(binding)
      Base64.getEncoder().encodeToString(StrictP256.sign(store().getKey("$p.sign", null) as PrivateKey, manifest))
    }
    AsyncFunction("qaSealPackage") { binding: String, request: String ->
      sealWithPrefix(qaUsable(binding), binding, request)
    }
    AsyncFunction("qaOpenPackage") { binding: String, envelope: String, trustedSender: String ->
      openWithPrefix(qaUsable(binding), binding, envelope, trustedSender)
    }
    AsyncFunction("prepareMediaKey") { binding: String ->
      LocalMediaVault(requireContext()).createKey(binding)
    }
    AsyncFunction("sealMedia") { binding: String, assetId: String, sourceUri: String ->
      LocalMediaVault(requireContext()).seal(binding, assetId, sourceUri)
    }
    AsyncFunction("readMediaRange") { binding: String, assetId: String, offset: Long, length: Int ->
      LocalMediaVault(requireContext()).readRange(binding, assetId, offset, length)
    }
    AsyncFunction("capability") { binding: String -> capability(binding) }
    AsyncFunction("installationId") {
      val context = requireContext()
      // App-private installation identifier, not hardware Android ID or account credentials.
      val prefs = context.getSharedPreferences("roadguard.offline.installation", 0)
      synchronized(this@RoadguardOfflineCryptoModule) {
        prefs.getString("device", null) ?: UUID.randomUUID().toString().also {
          check(prefs.edit().putString("device", it).commit()) { "installation_persistence_failed" }
        }
      }
    }
    AsyncFunction("createKeys") { binding: String ->
      createKeys(binding)
    }
    AsyncFunction("publicKeys") { binding: String ->
      usable(binding)
      val inspected = inspectKeyset(binding)
      val signSpki = inspected.signSpki ?: error("signing_public_key_missing")
      val agreeSpki = inspected.agreeSpki ?: error("agreement_public_key_missing")
      StrictP256.publicKey(signSpki)
      StrictP256.publicKey(agreeSpki)
      mapOf(
        "signingPublicKey" to signSpki,
        "encryptionPublicKey" to agreeSpki
      )
    }
    AsyncFunction("signManifest") { binding: String, manifest: String ->
      val p = usable(binding)
      withSigningKey(p, binding) { signingKey, _ ->
        Base64.getEncoder().encodeToString(StrictP256.sign(signingKey, manifest))
      }
    }
    AsyncFunction("verifyManifest") { publicKey: String, manifest: String, signature: String ->
      StrictP256.verify(publicKey, manifest, signature)
    }
    AsyncFunction("sealPackage") { binding: String, request: String ->
      sealWithPrefix(usable(binding), binding, request)
    }
    AsyncFunction("openPackage") { binding: String, envelope: String, trustedSender: String ->
      openWithPrefix(usable(binding), binding, envelope, trustedSender)
    }
  }
}
