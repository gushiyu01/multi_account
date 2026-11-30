package com.multichrome.android.browser

import android.content.Context
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.multichrome.android.data.InputValidation

object BrowserProfiles {
    const val UNSUPPORTED_MESSAGE = "此设备的 Android System WebView 不支持多账号空间隔离。请更新 Android System WebView 后重试；为避免账号串号，当前不会打开网页。"

    fun isSupported(): Boolean = try {
        WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    } catch (_: RuntimeException) {
        false
    }

    fun name(spaceId: String): String = "mc-${InputValidation.id(spaceId, "账号空间 ID")}"

    fun attach(webView: WebView, spaceId: String) {
        check(isSupported()) { UNSUPPORTED_MESSAGE }
        // This must happen before settings, clients, JavaScript calls, or navigation.
        WebViewCompat.setProfile(webView, name(spaceId))
    }

    fun deleteProfile(spaceId: String) {
        if (!isSupported()) return
        // Do not load Profile objects through ProfileStore: WebViewCompat.setProfile creates
        // the profile and ProfileStore.deleteProfile can then remove it after its WebViews die.
        ProfileStore.getInstance().deleteProfile(name(spaceId))
    }
}
