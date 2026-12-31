package com.opencode.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.documentfile.provider.DocumentFile
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var usbSerialManager: UsbSerialManager
    private lateinit var ubuntuRuntime: UbuntuRuntime

    private val prefs by lazy {
        getSharedPreferences("opencode_saf_prefs", Context.MODE_PRIVATE)
    }

    private val ignoredDirs = setOf(
        "node_modules", ".git", "dist", "build", ".next",
        ".gradle", "__pycache__", ".venv", "venv", ".cache"
    )

    private val textExtRegex = Regex(
        """\.(ts|tsx|js|jsx|mjs|cjs|json|md|txt|css|scss|html|htm|xml|svg|py|java|kt|kts|gradle|properties|yml|yaml|toml|ini|env|sh|bat|sql|rs|go|c|cpp|h|hpp|csv|gitignore|dockerignore|dockerfile|conf|cfg|log)$""",
        RegexOption.IGNORE_CASE
    )

    private val maxFiles = 250
    private val maxFileBytes = 512L * 1024L

    // Real Android Storage Access Framework (SAF) folder picker
    private val openTreeLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri: Uri? ->
        if (uri == null) {
            deliverPickedFolder(null)
            return@registerForActivityResult
        }
        try {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            contentResolver.takePersistableUriPermission(uri, flags)
            val doc = DocumentFile.fromTreeUri(this, uri)
            val folderName = doc?.name ?: uri.lastPathSegment ?: "Android Klasörü"
            prefs.edit()
                .putString("tree_uri", uri.toString())
                .putString("folder_name", folderName)
                .apply()

            val payload = JSONObject()
                .put("uri", uri.toString())
                .put("name", folderName)
                .toString()
            deliverPickedFolder(payload)
        } catch (_: Exception) {
            deliverPickedFolder(null)
        }
    }

    private fun deliverPickedFolder(payloadJson: String?) {
        val escaped = if (payloadJson == null) "null" else JSONObject.quote(payloadJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onAndroidSAFFolderPicked && window.__onAndroidSAFFolderPicked($escaped);",
                null
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#0A0A0C")
        window.navigationBarColor = Color.parseColor("#0A0A0C")

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0A0A0C"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mediaPlaybackRequiresUserGesture = false

            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val host = request.url.host ?: return false
                    if (host == "appassets.androidplatform.net") return false
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        true
                    } catch (_: Exception) {
                        false
                    }
                }
            }

            addJavascriptInterface(AndroidSAFBridge(), "AndroidSAF")
            addJavascriptInterface(AndroidUSBBridge(), "AndroidUSB")
            addJavascriptInterface(AndroidLinuxBridge(), "AndroidLinux")
            addJavascriptInterface(AndroidWebBridge(), "AndroidWeb")
            loadUrl("https://appassets.androidplatform.net/assets/index.html")
        }

        ubuntuRuntime = UbuntuRuntime(this)
        usbSerialManager = UsbSerialManager(
            context = this,
            onDevicesChanged = {
                runOnUiThread {
                    webView.evaluateJavascript("window.__onUsbDevicesChanged && window.__onUsbDevicesChanged();", null)
                }
            },
            onPermissionResult = { deviceName, granted ->
                val quoted = JSONObject.quote(deviceName)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.__onUsbPermissionResult && window.__onUsbPermissionResult($quoted, $granted);",
                        null
                    )
                }
            },
            onSerialData = { chunk ->
                val quoted = JSONObject.quote(chunk)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.__onUsbSerialData && window.__onUsbSerialData($quoted);",
                        null
                    )
                }
            }
        )
        usbSerialManager.register()

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onDestroy() {
        usbSerialManager.unregister()
        webView.destroy()
        super.onDestroy()
    }

    private fun isReadableTextFile(name: String): Boolean {
        return textExtRegex.containsMatchIn(name) || !name.contains('.')
    }

    private fun normalizeSegments(relativePath: String): List<String> {
        return relativePath
            .replace('\\', '/')
            .trim('/')
            .split('/')
            .filter { it.isNotEmpty() && it != "." && it != ".." }
    }

    private fun findOrCreateParent(root: DocumentFile, segments: List<String>, create: Boolean): DocumentFile? {
        var current: DocumentFile = root
        for (segment in segments.dropLast(1)) {
            val next = current.findFile(segment)
                ?: if (create) current.createDirectory(segment) else null
            if (next == null || !next.isDirectory) return null
            current = next
        }
        return current
    }

    inner class AndroidSAFBridge {

        @JavascriptInterface
        fun openFolderPicker() {
            runOnUiThread {
                openTreeLauncher.launch(null)
            }
        }

        @JavascriptInterface
        fun getSavedFolder(): String? {
            val uriStr = prefs.getString("tree_uri", null) ?: return null
            val name = prefs.getString("folder_name", "Android Klasörü") ?: "Android Klasörü"
            return try {
                val uri = Uri.parse(uriStr)
                val persisted = contentResolver.persistedUriPermissions.any {
                    it.uri == uri && it.isReadPermission && it.isWritePermission
                }
                if (!persisted) return null
                JSONObject()
                    .put("uri", uriStr)
                    .put("name", name)
                    .toString()
            } catch (_: Exception) {
                null
            }
        }

        @JavascriptInterface
        fun listFiles(treeUriStr: String): String {
            val arr = JSONArray()
            try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                    ?: return arr.toString()
                scanDir(root, "", arr)
            } catch (_: Exception) {
                // return partial or empty array
            }
            return arr.toString()
        }

        private fun scanDir(dir: DocumentFile, prefix: String, out: JSONArray) {
            if (out.length() >= maxFiles) return
            val children = dir.listFiles().sortedBy { it.name ?: "" }
            for (child in children) {
                if (out.length() >= maxFiles) break
                val name = child.name ?: continue
                if (child.isDirectory) {
                    if (ignoredDirs.contains(name)) continue
                    val nextPrefix = if (prefix.isEmpty()) name else "$prefix/$name"
                    scanDir(child, nextPrefix, out)
                } else if (child.isFile) {
                    if (!isReadableTextFile(name)) continue
                    if (child.length() > maxFileBytes) continue
                    val relPath = if (prefix.isEmpty()) name else "$prefix/$name"
                    out.put(JSONObject().put("path", relPath))
                }
            }
        }

        @JavascriptInterface
        fun readFile(treeUriStr: String, relativePath: String): String? {
            return try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                    ?: return null
                val segments = normalizeSegments(relativePath)
                if (segments.isEmpty()) return null
                val parent = findOrCreateParent(root, segments, create = false) ?: return null
                val file = parent.findFile(segments.last()) ?: return null
                if (!file.isFile) return null
                contentResolver.openInputStream(file.uri)?.use { stream ->
                    BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).readText()
                }
            } catch (_: Exception) {
                null
            }
        }

        @JavascriptInterface
        fun writeFile(treeUriStr: String, relativePath: String, content: String): Boolean {
            return try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                    ?: return false
                val segments = normalizeSegments(relativePath)
                if (segments.isEmpty()) return false
                val parent = findOrCreateParent(root, segments, create = true) ?: return false
                val fileName = segments.last()
                val existing = parent.findFile(fileName)
                val target = if (existing != null && existing.isFile) {
                    existing
                } else {
                    parent.createFile("application/octet-stream", fileName) ?: return false
                }
                contentResolver.openOutputStream(target.uri, "wt")?.use { out ->
                    OutputStreamWriter(out, StandardCharsets.UTF_8).use { writer ->
                        writer.write(content)
                        writer.flush()
                    }
                } ?: return false
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun deleteFile(treeUriStr: String, relativePath: String): Boolean {
            return try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                    ?: return false
                val segments = normalizeSegments(relativePath)
                if (segments.isEmpty()) return false
                val parent = findOrCreateParent(root, segments, create = false) ?: return false
                val target = parent.findFile(segments.last()) ?: return false
                target.delete()
            } catch (_: Exception) {
                false
            }
        }
    }

    inner class AndroidUSBBridge {

        @JavascriptInterface
        fun listUsbDevices(): String = usbSerialManager.listUsbDevicesJson()

        @JavascriptInterface
        fun requestPermission(deviceName: String) {
            runOnUiThread {
                usbSerialManager.requestPermission(deviceName)
            }
        }

        @JavascriptInterface
        fun connect(deviceName: String, baudRate: Int): Boolean {
            return usbSerialManager.connect(deviceName, baudRate)
        }

        @JavascriptInterface
        fun disconnect() {
            usbSerialManager.disconnect()
        }

        @JavascriptInterface
        fun sendUsbCommand(data: String, baudRate: Int): String {
            return usbSerialManager.sendCommandJson(data, baudRate)
        }

        @JavascriptInterface
        fun readUsbSerial(): String {
            return usbSerialManager.readSerialBuffer()
        }

        @JavascriptInterface
        fun getConnectedDevice(): String? {
            return usbSerialManager.getConnectedDeviceJson()
        }
    }

    inner class AndroidLinuxBridge {

        @JavascriptInterface
        fun getStatus(): String = ubuntuRuntime.getStatusJson()

        @JavascriptInterface
        fun installUbuntu(): Boolean = ubuntuRuntime.installUbuntuAsync()

        @JavascriptInterface
        fun installAndBootstrap(installPython: Boolean, installGcc: Boolean, installNode: Boolean): Boolean =
            ubuntuRuntime.installAndBootstrapAsync(installPython, installGcc, installNode)

        @JavascriptInterface
        fun removeUbuntu(): Boolean = ubuntuRuntime.removeUbuntu()

        @JavascriptInterface
        fun exec(command: String): String {
            val savedTreeUri = prefs.getString("tree_uri", null)
            return ubuntuRuntime.exec(command, savedTreeUri)
        }
    }

    inner class AndroidWebBridge {

        private fun isSafePublicUrl(rawUrl: String): Boolean {
            return try {
                val u = URL(rawUrl)
                val proto = u.protocol.lowercase()
                if (proto != "https" && proto != "http") return false
                val host = u.host.lowercase()
                if (host == "localhost" || host == "0.0.0.0" || host == "::1" || host.endsWith(".local")) return false
                if (host.startsWith("127.") || host.startsWith("10.") || host.startsWith("169.254.") || host.startsWith("192.168.")) return false
                true
            } catch (_: Exception) {
                false
            }
        }

        private fun stripHtml(raw: String): String {
            return raw
                .replace(Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("<[^>]+>"), " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&nbsp;", " ")
                .replace(Regex("\\s+"), " ")
                .trim()
        }

        private fun httpGetText(urlStr: String, timeoutMs: Int = 10000): String {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
                setRequestProperty("Accept-Language", "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7")
            }
            return try {
                val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
                stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
            } finally {
                conn.disconnect()
            }
        }

        @JavascriptInterface
        fun searchWeb(query: String, maxResults: Int): String {
            val out = JSONObject().put("query", query)
            val results = JSONArray()
            val limit = maxResults.coerceIn(1, 10)
            return try {
                val encoded = URLEncoder.encode(query, "UTF-8")
                val html = httpGetText("https://html.duckduckgo.com/html/?q=$encoded")
                val linkRegex = Regex("""class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>""", RegexOption.IGNORE_CASE)
                val snipRegex = Regex("""class="result__snippet"[^>]*>([\s\S]*?)</(?:a|div)>""", RegexOption.IGNORE_CASE)
                val links = linkRegex.findAll(html).toList()
                val snips = snipRegex.findAll(html).map { stripHtml(it.groupValues[1]) }.toList()

                for (i in links.indices) {
                    if (results.length() >= limit) break
                    var href = links[i].groupValues[1].replace("&amp;", "&")
                    val uddg = Regex("[?&]uddg=([^&]+)").find(href)
                    if (uddg != null) {
                        href = URLDecoder.decode(uddg.groupValues[1], "UTF-8")
                    } else if (href.startsWith("//")) {
                        href = "https:$href"
                    }
                    val title = stripHtml(links[i].groupValues[2])
                    if (isSafePublicUrl(href) && title.isNotEmpty()) {
                        results.put(
                            JSONObject()
                                .put("title", title)
                                .put("url", href)
                                .put("snippet", if (i < snips.size) snips[i] else "")
                                .put("source", "duckduckgo")
                        )
                    }
                }

                if (results.length() < 2) {
                    val wikiJson = httpGetText("https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=$encoded&format=json&srlimit=$limit")
                    val items = JSONObject(wikiJson).optJSONObject("query")?.optJSONArray("search")
                    if (items != null) {
                        for (i in 0 until items.length()) {
                            if (results.length() >= limit) break
                            val item = items.getJSONObject(i)
                            val title = item.optString("title")
                            results.put(
                                JSONObject()
                                    .put("title", title)
                                    .put("url", "https://en.wikipedia.org/wiki/${URLEncoder.encode(title.replace(' ', '_'), "UTF-8")}")
                                    .put("snippet", stripHtml(item.optString("snippet")))
                                    .put("source", "wikipedia")
                            )
                        }
                    }
                }

                out.put("ok", true).put("results", results).toString()
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "Web arama hatası").put("results", results).toString()
            }
        }

        @JavascriptInterface
        fun fetchWebPage(urlStr: String): String {
            val out = JSONObject().put("url", urlStr)
            if (!isSafePublicUrl(urlStr)) {
                return out.put("ok", false).put("error", "Geçersiz veya izin verilmeyen URL.").toString()
            }
            return try {
                val raw = httpGetText(urlStr, 12000)
                val titleMatch = Regex("<title[^>]*>([\\s\\S]*?)</title>", RegexOption.IGNORE_CASE).find(raw)
                val title = if (titleMatch != null) stripHtml(titleMatch.groupValues[1]) else urlStr
                val cleaned = stripHtml(raw)
                val truncated = cleaned.length > 12000
                out.put("ok", true)
                    .put("title", title)
                    .put("content", if (truncated) cleaned.substring(0, 12000) else cleaned)
                    .put("truncated", truncated)
                    .toString()
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "Web sayfası alınamadı.").toString()
            }
        }
    }
}
