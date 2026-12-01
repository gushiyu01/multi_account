package com.multichrome.android.browser

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri

/** Web pages may request browsable external URLs, never arbitrary native commands. */
object ExternalNavigation {
    private val blockedSchemes = setOf("intent", "javascript", "file", "content", "data", "blob", "about", "multichrome")

    fun sanitize(uri: Uri, ownPackage: String): Intent? {
        val parsed = if (uri.scheme.equals("intent", ignoreCase = true)) {
            try { Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME) } catch (_: Exception) { return null }
        } else Intent(Intent.ACTION_VIEW, uri)
        if (parsed.component != null || parsed.selector != null || parsed.`package` == ownPackage) return null
        if (parsed.action != null && parsed.action != Intent.ACTION_VIEW) return null
        val target = parsed.data ?: return null
        val scheme = target.scheme?.lowercase() ?: return null
        if (scheme in blockedSchemes || !Regex("^[a-z][a-z0-9+.-]*$").matches(scheme)) return null
        return Intent(Intent.ACTION_VIEW, target).apply {
            addCategory(Intent.CATEGORY_BROWSABLE)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            // A package hint is allowed only after stripping components, selectors, extras and grants.
            parsed.`package`?.let { setPackage(it) }
        }
    }

    fun resolve(context: Context, uri: Uri): Intent? {
        val safe = sanitize(uri, context.packageName) ?: return null
        val info = context.packageManager.resolveActivity(safe, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo ?: return null
        if (!info.exported || info.packageName == context.packageName) return null
        return safe
    }
}
