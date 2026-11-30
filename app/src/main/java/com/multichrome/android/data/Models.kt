package com.multichrome.android.data

data class Site(
    val id: String = "",
    val name: String = "",
    val url: String = "",
    val color: String = "#28634f",
)

data class Space(
    val id: String = "",
    val name: String = "",
    val note: String = "",
    val tags: List<String> = emptyList(),
    val memorySaver: String = "maximum",
    val createdAt: String = "",
)

data class AccountEntry(
    val id: String = "",
    val siteId: String = "",
    val spaceId: String = "",
    val label: String = "",
)

data class Shortcut(
    val id: String = "",
    val spaceId: String = "",
    val siteId: String? = null,
    val title: String = "",
    val url: String = "",
)

data class AppSettings(val chromePath: String? = null)

data class AppData(
    val schemaVersion: Int = 1,
    val sites: List<Site> = emptyList(),
    val spaces: List<Space> = emptyList(),
    val accounts: List<AccountEntry> = emptyList(),
    val shortcuts: List<Shortcut> = emptyList(),
    val settings: AppSettings = AppSettings(),
)

data class ChromeInstallation(val path: String, val version: String)

data class SpaceRuntime(
    val spaceId: String,
    val windowCount: Int = 0,
    val state: String = "stopped",
    val configurationPending: Boolean = false,
    val error: String? = null,
)

data class AppSnapshot(
    val data: AppData,
    val chrome: ChromeInstallation?,
    val runtime: List<SpaceRuntime>,
    val dataDirectory: String,
    val warnings: List<String>,
    val platform: String = "android",
    val browserCapability: BrowserCapability? = null,
)

data class BrowserCapability(val supported: Boolean, val message: String? = null)

data class PortableConfiguration(
    val schemaVersion: Int = 1,
    val sites: List<Site> = emptyList(),
    val spaces: List<Space> = emptyList(),
    val accounts: List<AccountEntry> = emptyList(),
    val shortcuts: List<Shortcut> = emptyList(),
)
