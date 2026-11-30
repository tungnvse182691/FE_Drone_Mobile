package roadguard.offline

import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.content.pm.ApplicationInfo
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.*
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import java.util.UUID
import org.json.JSONArray

/** Keys are never exported. Creation is explicit; missing keys never regenerate during signing. */
class RoadguardOfflineCryptoModule : Module() {
  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private fun qaEnabled(): Boolean {
    val context = appContext.reactContext ?: return false
    return context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 &&
      (Build.FINGERPRINT.startsWith("generic") || Build.FINGERPRINT.startsWith("google/sdk_gphone") || Build.MODEL.contains("Emulator") || Build.MODEL.contains("sdk_gphone"))
  }
  private fun prefix(binding: String, qa: Boolean = false): String {
    val a = JSONArray(binding)
    require(a.length() == 4 && a.getString(2) == "REPAIR_CREW")
    require(UUID.fromString(a.getString(0)).toString() == a.getString(0))
    require(UUID.fromString(a.getString(3)).toString() == a.getString(3))
    val uri = java.net.URI(a.getString(1))
    require(uri.scheme in listOf("http", "https") && uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null)
    if(qa) check(qaEnabled() && uri.scheme == "http" && uri.host in listOf("127.0.0.1", "localhost", "10.0.2.2") && uri.port == 18181 && uri.path == "/api/v1") { "QA_SANDBOX_REQUIRED" }
    return (if(qa) "roadguard.offline.qa.v1." else "roadguard.offline.v1.") + MessageDigest.getInstance("SHA-256").digest(binding.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
  }
  private fun level(alias: String): String {
    val key = store().getKey(alias, null) as? PrivateKey ?: return "MISSING"
    val info = KeyFactory.getInstance(key.algorithm, "AndroidKeyStore").getKeySpec(key, KeyInfo::class.java)
    return if (Build.VERSION.SDK_INT >= 31) when(info.securityLevel) {
      KeyProperties.SECURITY_LEVEL_STRONGBOX -> "STRONGBOX"
      KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "TRUSTED_ENVIRONMENT"
      KeyProperties.SECURITY_LEVEL_SOFTWARE -> "SOFTWARE"
      else -> "UNKNOWN"
    } else if(info.isInsideSecureHardware) "HARDWARE_UNSPECIFIED" else "SOFTWARE"
  }
  private fun capability(binding: String, qa: Boolean = false): Map<String, Any> {
    val p = prefix(binding, qa)
    val signing = level("$p.sign")
    val agreement = level("$p.agree")
    val hardware = if(qa) setOf("SOFTWARE", "STRONGBOX", "TRUSTED_ENVIRONMENT") else setOf("STRONGBOX", "TRUSTED_ENVIRONMENT")
    val signOk = Build.VERSION.SDK_INT >= 31 && signing in hardware
    val agreeOk = Build.VERSION.SDK_INT >= 31 && agreement in hardware
    return mapOf("available" to true, "apiLevel" to Build.VERSION.SDK_INT,
      "signingUsable" to signOk, "agreementUsable" to agreeOk,
      "securityLevel" to mapOf("signing" to signing, "agreement" to agreement),
      "reason" to if(Build.VERSION.SDK_INT < 31) "NATIVE_UNSUPPORTED_API" else if(!signOk || !agreeOk) "BLOCKED_NATIVE_KEY_OR_HARDWARE" else if(qa) "QA_SOFTWARE_NOT_PRODUCTION" else "NATIVE_RUNTIME_PROOF_REQUIRED")
  }
  private fun usable(binding: String): String {
    val c = capability(binding)
    check(c["signingUsable"] == true && c["agreementUsable"] == true) { "BLOCKED_NATIVE" }
    return prefix(binding)
  }
  private fun qaUsable(binding: String): String {
    val p = prefix(binding, true); val c = capability(binding, true)
    check(c["signingUsable"] == true && c["agreementUsable"] == true) { "BLOCKED_QA_NATIVE" }
    return p
  }
  private fun sealWithPrefix(p: String, binding: String, request: String): String {
    val ks = store(); val identity = JSONArray(binding)
    return HandoverPackageJson.seal(request, ks.getKey("$p.sign", null) as PrivateKey,
      Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded), identity.getString(0), identity.getString(3))
  }
  private fun openWithPrefix(p: String, binding: String, envelope: String, trustedSender: String): String {
    val ks = store(); val identity = JSONArray(binding)
    return HandoverPackageJson.open(envelope, ks.getKey("$p.agree", null) as PrivateKey,
      Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded), identity.getString(0), identity.getString(3), trustedSender)
  }
  private fun createKeys(binding: String, qa: Boolean = false): Map<String, Any> {
    check(Build.VERSION.SDK_INT >= 31) { "NATIVE_UNSUPPORTED_API" }
    val p = prefix(binding, qa)
    synchronized(this@RoadguardOfflineCryptoModule) {
      val ks = store()
      val signExists = ks.containsAlias("$p.sign")
      val agreeExists = ks.containsAlias("$p.agree")
      check(signExists == agreeExists) { "KEY_LOSS_RECOVERY_REQUIRED" }
      val context = appContext.reactContext ?: error("native_context_missing")
      val lifecycle = context.getSharedPreferences("roadguard.offline.key-lifecycle", 0)
      check(signExists || !lifecycle.getBoolean(p, false)) { "KEY_LOSS_RECOVERY_REQUIRED" }
      if(!signExists) {
        check(lifecycle.edit().putBoolean(p, true).commit()) { "key_lifecycle_persistence_failed" }
        for((suffix, purpose) in listOf("sign" to KeyProperties.PURPOSE_SIGN, "agree" to KeyProperties.PURPOSE_AGREE_KEY)) {
          val g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
          val spec = KeyGenParameterSpec.Builder("$p.$suffix", purpose).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
          if(suffix == "sign") spec.setDigests(KeyProperties.DIGEST_SHA256)
          g.initialize(spec.build()); g.generateKeyPair()
        }
      }
      return capability(binding, qa)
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
    AsyncFunction("qaCapability") { binding: String -> capability(binding, true) }
    AsyncFunction("qaCreateKeys") { binding: String -> createKeys(binding, true) }
    AsyncFunction("qaPublicKeys") { binding: String ->
      val p = prefix(binding, true); val c = capability(binding, true)
      check(c["signingUsable"] == true && c["agreementUsable"] == true) { "BLOCKED_QA_NATIVE" }
      val ks = store()
      mapOf("signingPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded),
        "encryptionPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded))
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
      LocalMediaVault(appContext.reactContext ?: error("native_context_missing")).createKey(binding)
    }
    AsyncFunction("sealMedia") { binding: String, assetId: String, sourceUri: String ->
      LocalMediaVault(appContext.reactContext ?: error("native_context_missing")).seal(binding, assetId, sourceUri)
    }
    AsyncFunction("readMediaRange") { binding: String, assetId: String, offset: Long, length: Int ->
      LocalMediaVault(appContext.reactContext ?: error("native_context_missing")).readRange(binding, assetId, offset, length)
    }
    AsyncFunction("capability") { binding: String -> capability(binding) }
    AsyncFunction("installationId") {
      val context = appContext.reactContext ?: error("native_context_missing")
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
      val p = usable(binding); val ks = store()
      mapOf("signingPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.sign").publicKey.encoded),
        "encryptionPublicKey" to Base64.getEncoder().encodeToString(ks.getCertificate("$p.agree").publicKey.encoded))
    }
    AsyncFunction("signManifest") { binding: String, manifest: String ->
      val p = usable(binding)
      Base64.getEncoder().encodeToString(StrictP256.sign(store().getKey("$p.sign", null) as PrivateKey, manifest))
    }
    AsyncFunction("verifyManifest") { publicKey: String, manifest: String, signature: String -> StrictP256.verify(publicKey, manifest, signature) }
    AsyncFunction("sealPackage") { binding: String, request: String ->
      sealWithPrefix(usable(binding), binding, request)
    }
    AsyncFunction("openPackage") { binding: String, envelope: String, trustedSender: String ->
      openWithPrefix(usable(binding), binding, envelope, trustedSender)
    }
  }
}
