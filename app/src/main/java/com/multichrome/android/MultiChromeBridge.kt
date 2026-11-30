package com.multichrome.android

import android.webkit.JavascriptInterface

/** Exposed only by MainActivity's bundled local management page. */
class MultiChromeBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun invoke(callId: String, method: String, argsJson: String) {
        activity.dispatchBridgeCall(callId, method, argsJson)
    }

    @JavascriptInterface
    fun invokeChunk(callId: String, method: String, index: Int, total: Int, chunk: String) {
        activity.dispatchBridgeChunk(callId, method, index, total, chunk)
    }
}
