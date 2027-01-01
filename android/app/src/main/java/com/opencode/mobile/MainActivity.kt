package com.opencode.mobile

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.DocumentsContract
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.documentfile.provider.DocumentFile
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import android.util.Base64

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var usbSerialManager: UsbSerialManager
    private lateinit var ubuntuRuntime: UbuntuRuntime

    private val prefs by lazy {
        getSharedPreferences("opencode_saf_prefs", Context.MODE_PRIVATE)
    }

    private val appPrefs by lazy {
        getSharedPreferences("opencode_app_prefs", Context.MODE_PRIVATE)
    }

    private val ignoredDirs = setOf(
        "node_modules", ".git", ".opencode", "dist", "build", ".next",
        ".gradle", "__pycache__", ".venv", "venv", ".cache", ".idea", ".vscode",
        "coverage", "out", "target"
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
            try {
                val rwFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                contentResolver.takePersistableUriPermission(uri, rwFlags)
            } catch (_: Exception) {
                try {
                    contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                } catch (_: Exception) {
                    // continue even if device provider restricts persistable write/read flag
                }
            }
            val doc = DocumentFile.fromTreeUri(this, uri)
            val folderName = doc?.name ?: uri.lastPathSegment ?: "Android Klasörü"
            val persistedWrite = contentResolver.persistedUriPermissions.any {
                it.uri == uri && it.isWritePermission
            }
            val readOnly = !(persistedWrite || (doc?.canWrite() == true))
            prefs.edit()
                .putString("tree_uri", uri.toString())
                .putString("folder_name", folderName)
                .apply()

            val payload = JSONObject()
                .put("uri", uri.toString())
                .put("name", folderName)
                .put("readOnly", readOnly)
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
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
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
                    val response = assetLoader.shouldInterceptRequest(request.url) ?: return null
                    val path = (request.url.path ?: "").lowercase()
                    when {
                        path.endsWith(".js") || path.endsWith(".mjs") -> response.mimeType = "application/javascript"
                        path.endsWith(".css") -> response.mimeType = "text/css"
                        path.endsWith(".html") || path.endsWith(".htm") -> response.mimeType = "text/html"
                        path.endsWith(".json") -> response.mimeType = "application/json"
                        path.endsWith(".svg") -> response.mimeType = "image/svg+xml"
                        path.endsWith(".wasm") -> response.mimeType = "application/wasm"
                    }
                    return response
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
            addJavascriptInterface(AndroidPrefsBridge(), "AndroidPrefs")
            addJavascriptInterface(AndroidSystemBridge(), "AndroidSystem")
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

        setContentView(R.layout.activity_main)
        val rootContainer = findViewById<android.view.ViewGroup>(R.id.root_container)
        rootContainer.addView(
            webView,
            android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        window.statusBarColor = android.graphics.Color.BLACK
        window.navigationBarColor = android.graphics.Color.BLACK
        androidx.core.view.WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val types = androidx.core.view.WindowInsetsCompat.Type.systemBars() or
                        androidx.core.view.WindowInsetsCompat.Type.displayCutout() or
                        androidx.core.view.WindowInsetsCompat.Type.ime()
            val insets = windowInsets.getInsets(types)
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            androidx.core.view.WindowInsetsCompat.CONSUMED
        }
        androidx.core.view.ViewCompat.requestApplyInsets(rootContainer)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){try{return window.__handleAndroidBackPress ? Boolean(window.__handleAndroidBackPress()) : false;}catch(e){return false;}})();"
                ) { rawResult ->
                    if (rawResult == "true") return@evaluateJavascript
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    override fun onDestroy() {
        try {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            stopService(Intent(this, AgentForegroundService::class.java))
        } catch (_: Exception) {
            // ignore cleanup errors
        }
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

        @Volatile
        private var lastSafError: String? = null

        private fun inferMimeType(fileName: String): String {
            val ext = fileName.substringAfterLast('.', "").lowercase()
            return when (ext) {
                "ts", "tsx", "jsx", "mjs", "cjs" -> "text/plain"
                "kt", "kts", "java", "py", "rs", "go", "c", "cpp", "h", "sh", "yaml", "yml", "toml", "md", "env" -> "text/plain"
                "json" -> "application/json"
                "html", "htm" -> "text/html"
                "css", "scss" -> "text/css"
                "js" -> "application/javascript"
                "svg" -> "image/svg+xml"
                "xml" -> "application/xml"
                else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "text/plain"
            }
        }

        private fun writeBytesCleanly(target: DocumentFile, bytes: ByteArray): Boolean {
            val modes = listOf("rwt", "wt", "w")
            for (mode in modes) {
                try {
                    val stream = contentResolver.openOutputStream(target.uri, mode) ?: continue
                    stream.use { out ->
                        out.write(bytes)
                        out.flush()
                    }
                    // Verify no stale trailing bytes remained if provider ignored truncate on "w"
                    if (mode == "w" && target.length() > bytes.size.toLong()) {
                        return false
                    }
                    return true
                } catch (_: Exception) {
                    // try next mode
                }
            }
            return false
        }

        @JavascriptInterface
        fun getLastError(): String? = lastSafError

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
                val persistedPerm = contentResolver.persistedUriPermissions.firstOrNull {
                    it.uri == uri
                }
                val doc = DocumentFile.fromTreeUri(this@MainActivity, uri)
                val canRead = (persistedPerm?.isReadPermission == true) || (doc?.canRead() == true)
                if (!canRead) return null
                val canWrite = (persistedPerm?.isWritePermission == true) || (doc?.canWrite() == true)
                JSONObject()
                    .put("uri", uriStr)
                    .put("name", name)
                    .put("readOnly", !canWrite)
                    .toString()
            } catch (_: Exception) {
                null
            }
        }

        @JavascriptInterface
        fun verifyAndInitWorkspace(treeUriStr: String): String {
            lastSafError = null
            val out = JSONObject()
            return try {
                val uri = Uri.parse(treeUriStr)
                val treeDocId = try {
                    DocumentsContract.getTreeDocumentId(uri) ?: ""
                } catch (_: Exception) {
                    ""
                }
                val root = DocumentFile.fromTreeUri(this@MainActivity, uri)
                val isRootDownload =
                    treeDocId.equals("primary:Download", ignoreCase = true) ||
                        treeDocId.equals("primary:Downloads", ignoreCase = true) ||
                        treeDocId.endsWith(":Download", ignoreCase = true) ||
                        treeDocId.endsWith(":Downloads", ignoreCase = true)

                if (root == null || !root.exists() || !root.isDirectory || !root.canWrite()) {
                    val msg = if (isRootDownload) {
                        "Android güvenliği gereği ana Download klasörüne yazılamaz; lütfen içinde yeni bir klasör açıp onu seçin."
                    } else {
                        "Seçilen klasöre yazma izni alınamadı; lütfen içinde yeni bir alt klasör açıp onu seçin."
                    }
                    lastSafError = msg
                    return out.put("ok", false)
                        .put("isRootDownload", isRootDownload)
                        .put("error", msg)
                        .toString()
                }

                val opencodeDir = root.findFile(".opencode") ?: root.createDirectory(".opencode")
                if (opencodeDir == null || !opencodeDir.isDirectory || !opencodeDir.canWrite()) {
                    val msg = if (isRootDownload) {
                        "Android güvenliği gereği ana Download klasörüne yazılamaz; lütfen içinde yeni bir klasör açıp onu seçin."
                    } else {
                        "Çalışma klasöründe .opencode dizini oluşturulamadı; lütfen başka bir klasör seçin."
                    }
                    lastSafError = msg
                    return out.put("ok", false)
                        .put("isRootDownload", isRootDownload)
                        .put("error", msg)
                        .toString()
                }

                // Real write + verify + cleanup test inside .opencode/.write_test
                opencodeDir.findFile(".write_test")?.delete()
                val probe = opencodeDir.createFile("text/plain", ".write_test")
                val testBytes = "ok_${System.currentTimeMillis()}".toByteArray(StandardCharsets.UTF_8)
                val wrote = probe != null && writeBytesCleanly(probe, testBytes)
                val readBackOk = if (wrote && probe != null) {
                    try {
                        val text = contentResolver.openInputStream(probe.uri)?.use { stream ->
                            BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).readText()
                        } ?: ""
                        text.startsWith("ok_")
                    } catch (_: Exception) {
                        false
                    }
                } else {
                    false
                }
                try {
                    probe?.delete()
                } catch (_: Exception) {
                    // ignore cleanup error
                }

                if (!wrote || !readBackOk) {
                    val msg = if (isRootDownload) {
                        "Android güvenliği gereği ana Download klasörüne yazılamaz; lütfen içinde yeni bir klasör açıp onu seçin."
                    } else {
                        "Klasör yazma testi başarısız oldu; lütfen Download içinde yeni bir klasör açıp onu seçin."
                    }
                    lastSafError = msg
                    return out.put("ok", false)
                        .put("isRootDownload", isRootDownload)
                        .put("error", msg)
                        .toString()
                }

                out.put("ok", true)
                    .put("isRootDownload", false)
                    .toString()
            } catch (e: Exception) {
                val msg = e.message ?: "Klasör yazma testi başarısız oldu."
                lastSafError = msg
                out.put("ok", false)
                    .put("isRootDownload", false)
                    .put("error", msg)
                    .toString()
            }
        }

        @JavascriptInterface
        fun listFiles(treeUriStr: String): String {
            val arr = JSONArray()
            try {
                val treeUri = Uri.parse(treeUriStr)
                val rootDocId = DocumentsContract.getTreeDocumentId(treeUri)
                if (!scanTreeFast(treeUri, rootDocId, "", arr)) {
                    val root = DocumentFile.fromTreeUri(this@MainActivity, treeUri)
                        ?: return arr.toString()
                    scanDir(root, "", arr)
                }
            } catch (_: Exception) {
                try {
                    val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                        ?: return arr.toString()
                    scanDir(root, "", arr)
                } catch (_: Exception) {
                    // return partial or empty array
                }
            }
            return arr.toString()
        }

        private fun scanTreeFast(treeUri: Uri, parentDocId: String, prefix: String, out: JSONArray): Boolean {
            if (out.length() >= maxFiles) return true
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
            val projection = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE
            )
            val entries = mutableListOf<Triple<String, String, Boolean>>()
            val filesToAdd = mutableListOf<String>()
            val cursor = contentResolver.query(childrenUri, projection, null, null, null) ?: return false
            cursor.use { c ->
                val idIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val sizeIdx = c.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                if (idIdx < 0 || nameIdx < 0 || mimeIdx < 0) return false
                while (c.moveToNext()) {
                    val docId = c.getString(idIdx) ?: continue
                    val name = c.getString(nameIdx) ?: continue
                    val mime = c.getString(mimeIdx) ?: ""
                    val isDir = mime == DocumentsContract.Document.MIME_TYPE_DIR
                    if (isDir) {
                        if (ignoredDirs.contains(name)) continue
                        entries.add(Triple(docId, name, true))
                    } else {
                        if (!isReadableTextFile(name)) continue
                        val size = if (sizeIdx >= 0 && !c.isNull(sizeIdx)) c.getLong(sizeIdx) else 0L
                        if (size > maxFileBytes) continue
                        val relPath = if (prefix.isEmpty()) name else "$prefix/$name"
                        filesToAdd.add(relPath)
                    }
                }
            }
            filesToAdd.sort()
            for (rel in filesToAdd) {
                if (out.length() >= maxFiles) break
                out.put(JSONObject().put("path", rel))
            }
            entries.sortBy { it.second }
            for ((docId, name, _) in entries) {
                if (out.length() >= maxFiles) break
                val nextPrefix = if (prefix.isEmpty()) name else "$prefix/$name"
                scanTreeFast(treeUri, docId, nextPrefix, out)
            }
            return true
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
            } catch (e: Exception) {
                lastSafError = e.message ?: "Dosya okunamadı."
                null
            }
        }

        @JavascriptInterface
        fun writeFile(treeUriStr: String, relativePath: String, content: String): Boolean {
            lastSafError = null
            return try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                if (root == null) {
                    lastSafError = "Seçili SAF klasörüne erişilemiyor."
                    return false
                }
                if (!root.canWrite()) {
                    lastSafError = "Seçili klasör salt okunur; yazma izni bulunmuyor."
                    return false
                }
                val segments = normalizeSegments(relativePath)
                if (segments.isEmpty()) {
                    lastSafError = "Geçersiz dosya yolu."
                    return false
                }
                val parent = findOrCreateParent(root, segments, create = true)
                if (parent == null) {
                    lastSafError = "Alt klasör oluşturulamadı: ${segments.dropLast(1).joinToString("/")}"
                    return false
                }
                val fileName = segments.last()
                val mime = inferMimeType(fileName)
                val bytes = content.toByteArray(StandardCharsets.UTF_8)
                val existing = parent.findFile(fileName)
                if (existing != null && existing.isDirectory) {
                    lastSafError = "Aynı adda bir klasör zaten mevcut: $fileName"
                    return false
                }

                if (existing != null && existing.isFile) {
                    if (writeBytesCleanly(existing, bytes)) {
                        return true
                    }
                    // Fallback for providers that refuse truncate/overwrite: delete and recreate
                    if (!existing.delete()) {
                        lastSafError = "Mevcut dosya üzerine yazılamadı: $fileName"
                        return false
                    }
                }

                val created = parent.createFile(mime, fileName)
                if (created == null) {
                    lastSafError = "Dosya oluşturulamadı: $fileName"
                    return false
                }
                val ok = writeBytesCleanly(created, bytes)
                if (!ok) {
                    lastSafError = "Dosya içeriği yazılamadı: $fileName"
                }
                ok
            } catch (e: Exception) {
                lastSafError = e.message ?: "SAF yazma hatası."
                false
            }
        }

        @JavascriptInterface
        fun deleteFile(treeUriStr: String, relativePath: String): Boolean {
            lastSafError = null
            return try {
                val root = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(treeUriStr))
                if (root == null) {
                    lastSafError = "Seçili SAF klasörüne erişilemiyor."
                    return false
                }
                val segments = normalizeSegments(relativePath)
                if (segments.isEmpty()) {
                    lastSafError = "Geçersiz dosya yolu."
                    return false
                }
                val parent = findOrCreateParent(root, segments, create = false) ?: return false
                val target = parent.findFile(segments.last()) ?: return false
                val deleted = target.delete()
                if (!deleted) {
                    lastSafError = "Dosya silinemedi: ${segments.last()}"
                }
                deleted
            } catch (e: Exception) {
                lastSafError = e.message ?: "SAF silme hatası."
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

        @JavascriptInterface
        fun getLastError(): String? {
            return usbSerialManager.getLastError()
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

        private fun httpGetWithHeaders(urlStr: String, acceptHeader: String, timeoutMs: Int = 12000): Pair<Int, String> {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "OpenCodeMobileAgent/1.0")
                setRequestProperty("Accept", acceptHeader)
            }
            return try {
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
                code to text
            } finally {
                conn.disconnect()
            }
        }

        @JavascriptInterface
        fun downloadFromGitHub(urlStr: String, branchOverride: String, maxFiles: Int): String {
            val out = JSONObject()
            val files = JSONArray()
            val limit = maxFiles.coerceIn(1, 40)
            val cleanInput = urlStr.trim()
            if (cleanInput.isEmpty()) {
                return out.put("ok", false).put("files", files).put("error", "GitHub adresi gereklidir.").toString()
            }

            return try {
                // Case 1: direct raw.githubusercontent.com URL
                if (cleanInput.startsWith("https://raw.githubusercontent.com/", ignoreCase = true) ||
                    cleanInput.startsWith("http://raw.githubusercontent.com/", ignoreCase = true)
                ) {
                    val u = URL(cleanInput)
                    val (code, body) = httpGetWithHeaders(u.toString(), "text/plain,*/*")
                    if (code !in 200..299) {
                        return out.put("ok", false).put("files", files).put("error", "Dosya indirilemedi (HTTP $code).").toString()
                    }
                    val segs = u.path.split('/').filter { it.isNotEmpty() }
                    val fileName = if (segs.size > 3) segs.drop(3).joinToString("/") else "downloaded_file.txt"
                    val capped = if (body.length > 260000) body.substring(0, 260000) else body
                    files.put(JSONObject().put("path", fileName).put("content", capped))
                    return out.put("ok", true)
                        .put("repo", segs.take(2).joinToString("/"))
                        .put("branch", segs.getOrNull(2) ?: "")
                        .put("files", files)
                        .put("skippedCount", 0)
                        .toString()
                }

                val normalized = if (Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$").matches(cleanInput)) {
                    "https://github.com/$cleanInput"
                } else {
                    cleanInput
                }
                val parsed = URL(normalized)
                val host = parsed.host.lowercase()
                if (host != "github.com" && host != "www.github.com") {
                    return out.put("ok", false).put("files", files).put("error", "Sadece github.com veya raw.githubusercontent.com adresleri desteklenir.").toString()
                }

                val segs = parsed.path.replace(Regex("\\.git$", RegexOption.IGNORE_CASE), "")
                    .split('/')
                    .filter { it.isNotEmpty() }
                if (segs.size < 2) {
                    return out.put("ok", false).put("files", files).put("error", "Geçerli bir GitHub sahip/repo adresi girin.").toString()
                }

                val owner = segs[0]
                val repo = segs[1]
                val kind = segs.getOrNull(2) ?: ""

                // Case 2: Single blob file
                if (kind == "blob" && segs.size >= 5) {
                    val ref = branchOverride.trim().ifEmpty { segs[3] }
                    val filePath = segs.drop(4).joinToString("/")
                    val rawTarget = "https://raw.githubusercontent.com/$owner/$repo/${URLEncoder.encode(ref, "UTF-8")}/$filePath"
                    val (code, body) = httpGetWithHeaders(rawTarget, "text/plain,*/*")
                    if (code !in 200..299) {
                        return out.put("ok", false).put("files", files).put("error", "Dosya indirilemedi (HTTP $code).").toString()
                    }
                    val capped = if (body.length > 260000) body.substring(0, 260000) else body
                    files.put(JSONObject().put("path", filePath).put("content", capped))
                    return out.put("ok", true)
                        .put("repo", "$owner/$repo")
                        .put("branch", ref)
                        .put("files", files)
                        .put("skippedCount", 0)
                        .toString()
                }

                // Case 3: Repo or subdirectory tree
                var branch = branchOverride.trim().ifEmpty { if (kind == "tree" && segs.size >= 4) segs[3] else "" }
                val subPrefix = if (kind == "tree" && segs.size > 4) "${segs.drop(4).joinToString("/")}/" else ""

                if (branch.isEmpty()) {
                    val (metaCode, metaBody) = httpGetWithHeaders(
                        "https://api.github.com/repos/$owner/$repo",
                        "application/vnd.github+json"
                    )
                    if (metaCode !in 200..299) {
                        return out.put("ok", false).put("files", files).put("error", "Repo bilgisi alınamadı (HTTP $metaCode).").toString()
                    }
                    branch = JSONObject(metaBody).optString("default_branch", "main").ifEmpty { "main" }
                }

                val (treeCode, treeBody) = httpGetWithHeaders(
                    "https://api.github.com/repos/$owner/$repo/git/trees/${URLEncoder.encode(branch, "UTF-8")}?recursive=1",
                    "application/vnd.github+json"
                )
                if (treeCode !in 200..299) {
                    return out.put("ok", false).put("files", files).put("error", "Repo dosya ağacı alınamadı (HTTP $treeCode).").toString()
                }

                val treeArr = JSONObject(treeBody).optJSONArray("tree") ?: JSONArray()
                val candidates = mutableListOf<String>()
                for (i in 0 until treeArr.length()) {
                    val entry = treeArr.optJSONObject(i) ?: continue
                    if (entry.optString("type") != "blob") continue
                    val p = entry.optString("path")
                    if (p.isEmpty()) continue
                    if (subPrefix.isNotEmpty() && !p.startsWith(subPrefix)) continue
                    val parts = p.split('/')
                    if (parts.any { ignoredDirs.contains(it) }) continue
                    if (entry.optLong("size", 0L) > 256L * 1024L) continue
                    val baseName = parts.lastOrNull() ?: continue
                    if (!isReadableTextFile(baseName)) continue
                    candidates.add(p)
                }

                val chosen = candidates.take(limit)
                val skippedCount = (candidates.size - chosen.size).coerceAtLeast(0)
                for (p in chosen) {
                    val rawTarget = "https://raw.githubusercontent.com/$owner/$repo/${URLEncoder.encode(branch, "UTF-8")}/$p"
                    val (fCode, fBody) = httpGetWithHeaders(rawTarget, "text/plain,*/*", 10000)
                    if (fCode in 200..299) {
                        files.put(JSONObject().put("path", p).put("content", fBody))
                    }
                }

                out.put("ok", true)
                    .put("repo", "$owner/$repo")
                    .put("branch", branch)
                    .put("files", files)
                    .put("skippedCount", skippedCount)
                    .toString()
            } catch (e: Exception) {
                out.put("ok", false).put("files", files).put("error", e.message ?: "GitHub indirme hatası.").toString()
            }
        }

        @JavascriptInterface
        fun openExternalBrowser(urlStr: String): Boolean {
            return try {
                val trimmed = urlStr.trim()
                val parsed = Uri.parse(trimmed)
                val scheme = parsed.scheme?.lowercase() ?: ""
                if (scheme != "https" && scheme != "http") return false
                runOnUiThread {
                    try {
                        val customTabsIntent = CustomTabsIntent.Builder()
                            .setShowTitle(true)
                            .build()
                        customTabsIntent.launchUrl(this@MainActivity, parsed)
                    } catch (_: Exception) {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, parsed))
                        } catch (_: Exception) {
                            // no browser handler
                        }
                    }
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun copyToClipboard(text: String): Boolean {
            return try {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("OpenCode", text))
                true
            } catch (_: Exception) {
                false
            }
        }

        private fun httpPostFormJson(urlStr: String, formBody: String): Pair<Int, String> {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 12000
                readTimeout = 12000
                doOutput = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                setRequestProperty("User-Agent", "OpenCodeMobileAgent/1.0")
            }
            return try {
                conn.outputStream.use { os ->
                    os.write(formBody.toByteArray(StandardCharsets.UTF_8))
                    os.flush()
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
                code to text
            } finally {
                conn.disconnect()
            }
        }

        @JavascriptInterface
        fun githubDeviceStart(clientId: String, scope: String): String {
            val out = JSONObject()
            val cid = clientId.trim()
            if (cid.isEmpty()) {
                return out.put("ok", false).put("missingClientId", true).put("error", "GitHub Client ID gerekli.").toString()
            }
            return try {
                val sc = scope.trim().ifEmpty { "repo read:user user:email" }
                val body = "client_id=${URLEncoder.encode(cid, "UTF-8")}&scope=${URLEncoder.encode(sc, "UTF-8")}"
                val (code, raw) = httpPostFormJson("https://github.com/login/device/code", body)
                val parsed = JSONObject(raw)
                if (code !in 200..299 || parsed.optString("device_code").isEmpty()) {
                    return out.put("ok", false)
                        .put("error", parsed.optString("error_description", parsed.optString("error", "Device code alınamadı.")))
                        .toString()
                }
                out.put("ok", true)
                    .put("device_code", parsed.optString("device_code"))
                    .put("user_code", parsed.optString("user_code"))
                    .put("verification_uri", parsed.optString("verification_uri", "https://github.com/login/device"))
                    .put("expires_in", parsed.optInt("expires_in", 900))
                    .put("interval", parsed.optInt("interval", 5))
                    .toString()
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "Device Flow başlatılamadı.").toString()
            }
        }

        @JavascriptInterface
        fun githubDevicePoll(clientId: String, deviceCode: String): String {
            val out = JSONObject()
            val cid = clientId.trim()
            val dc = deviceCode.trim()
            if (cid.isEmpty() || dc.isEmpty()) {
                return out.put("ok", false).put("error", "Client ID ve Device Code gerekli.").toString()
            }
            return try {
                val body = "client_id=${URLEncoder.encode(cid, "UTF-8")}&device_code=${URLEncoder.encode(dc, "UTF-8")}&grant_type=${URLEncoder.encode("urn:ietf:params:oauth:grant-type:device_code", "UTF-8")}"
                val (code, raw) = httpPostFormJson("https://github.com/login/oauth/access_token", body)
                val parsed = JSONObject(raw)
                val err = parsed.optString("error")
                if (err.isNotEmpty()) {
                    val status = if (err == "authorization_pending" || err == "slow_down") err else "error"
                    return out.put("ok", true)
                        .put("status", status)
                        .put("error", parsed.optString("error_description", err))
                        .put("interval", parsed.optInt("interval", 5))
                        .toString()
                }
                val token = parsed.optString("access_token")
                if (code !in 200..299 || token.isEmpty()) {
                    return out.put("ok", false).put("status", "error").put("error", "Access token alınamadı.").toString()
                }
                out.put("ok", true)
                    .put("status", "authorized")
                    .put("access_token", token)
                    .toString()
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "Polling hatası.").toString()
            }
        }

        @JavascriptInterface
        fun githubFetchUserRepos(accessToken: String): String {
            val out = JSONObject()
            val token = accessToken.trim()
            if (token.isEmpty()) {
                return out.put("ok", false).put("error", "Access token gerekli.").toString()
            }
            return try {
                fun authedGet(urlStr: String): Pair<Int, String> {
                    val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 10000
                        readTimeout = 10000
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Accept", "application/vnd.github+json")
                        setRequestProperty("User-Agent", "OpenCodeMobileAgent/1.0")
                    }
                    return try {
                        val code = conn.responseCode
                        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                        val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
                        code to text
                    } finally {
                        conn.disconnect()
                    }
                }

                var accountLabel = "GitHub Hesabı"
                val (uCode, uRaw) = authedGet("https://api.github.com/user")
                if (uCode in 200..299) {
                    val login = JSONObject(uRaw).optString("login")
                    if (login.isNotEmpty()) accountLabel = "@$login"
                }

                val reposArr = JSONArray()
                val (rCode, rRaw) = authedGet("https://api.github.com/user/repos?sort=updated&per_page=15")
                if (rCode in 200..299) {
                    val rawList = JSONArray(rRaw)
                    for (i in 0 until minOf(rawList.length(), 15)) {
                        val item = rawList.optJSONObject(i) ?: continue
                        val fullName = item.optString("full_name")
                        if (fullName.isNotEmpty()) {
                            reposArr.put(
                                JSONObject()
                                    .put("full_name", fullName)
                                    .put("private", item.optBoolean("private", false))
                                    .put("default_branch", item.optString("default_branch", "main"))
                            )
                        }
                    }
                }

                out.put("ok", true)
                    .put("accountLabel", accountLabel)
                    .put("repos", reposArr)
                    .toString()
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "GitHub repoları alınamadı.").toString()
            }
        }

        private val httpExecutor = Executors.newCachedThreadPool()
        private val activeHttpConnections = ConcurrentHashMap<String, HttpURLConnection>()

        @JavascriptInterface
        fun startHttpStream(requestId: String, reqJson: String): Boolean {
            val reqId = requestId.trim()
            if (reqId.isEmpty()) return false
            httpExecutor.submit {
                var conn: HttpURLConnection? = null
                try {
                    val req = JSONObject(reqJson)
                    val urlStr = req.getString("url").trim()
                    val url = URL(urlStr)
                    val proto = url.protocol.lowercase()
                    if (proto != "https" && proto != "http") {
                        throw IllegalArgumentException("Sadece http veya https adresleri desteklenir.")
                    }

                    val method = req.optString("method", "GET").uppercase()
                    val headersObj = req.optJSONObject("headers")
                    val bodyStr = if (req.has("body") && !req.isNull("body")) req.getString("body") else null
                    val timeoutMs = req.optInt("timeoutMs", 60000).coerceIn(5000, 300000)

                    conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = method
                        connectTimeout = timeoutMs
                        readTimeout = timeoutMs
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "OpenCodeMobileAgent/1.0")
                        if (headersObj != null) {
                            val keys = headersObj.keys()
                            while (keys.hasNext()) {
                                val k = keys.next()
                                val v = headersObj.optString(k, "")
                                if (k.isNotEmpty() && v.isNotEmpty()) {
                                    setRequestProperty(k, v)
                                }
                            }
                        }
                        if (method != "GET" && method != "HEAD" && bodyStr != null) {
                            doOutput = true
                            outputStream.use { os ->
                                os.write(bodyStr.toByteArray(StandardCharsets.UTF_8))
                                os.flush()
                            }
                        }
                    }

                    activeHttpConnections[reqId] = conn
                    val code = conn.responseCode
                    val statusText = conn.responseMessage ?: ""
                    val headersMap = JSONObject()
                    for ((headerName, headerValues) in conn.headerFields) {
                        if (headerName != null && headerValues.isNotEmpty()) {
                            headersMap.put(headerName.lowercase(), headerValues.joinToString(", "))
                        }
                    }

                    val safeHeadersJson = headersMap.toString()
                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.__onAndroidHttpHeader && window.__onAndroidHttpHeader(${JSONObject.quote(reqId)}, $code, ${JSONObject.quote(statusText)}, ${JSONObject.quote(safeHeadersJson)});",
                            null
                        )
                    }

                    val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                    if (stream != null) {
                        val buffer = ByteArray(8192)
                        var read: Int
                        while (stream.read(buffer).also { read = it } != -1) {
                            if (!activeHttpConnections.containsKey(reqId)) break
                            val base64Chunk = Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP)
                            runOnUiThread {
                                webView.evaluateJavascript(
                                    "window.__onAndroidHttpChunk && window.__onAndroidHttpChunk(${JSONObject.quote(reqId)}, ${JSONObject.quote(base64Chunk)});",
                                    null
                                )
                            }
                        }
                        try { stream.close() } catch (_: Exception) {}
                    }

                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.__onAndroidHttpDone && window.__onAndroidHttpDone(${JSONObject.quote(reqId)});",
                            null
                        )
                    }
                } catch (e: Exception) {
                    val errMsg = e.message ?: "Ağ bağlantı hatası"
                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.__onAndroidHttpError && window.__onAndroidHttpError(${JSONObject.quote(reqId)}, ${JSONObject.quote(errMsg)});",
                            null
                        )
                    }
                } finally {
                    val removed = activeHttpConnections.remove(reqId)
                    try { removed?.disconnect() } catch (_: Exception) {}
                }
            }
            return true
        }

        @JavascriptInterface
        fun cancelHttpStream(requestId: String): Boolean {
            val reqId = requestId.trim()
            val conn = activeHttpConnections.remove(reqId) ?: return false
            try {
                httpExecutor.submit {
                    try { conn.disconnect() } catch (_: Exception) {}
                }
                return true
            } catch (_: Exception) {
                return false
            }
        }

        @JavascriptInterface
        fun httpRequestSync(reqJson: String): String {
            val out = JSONObject()
            return try {
                val req = JSONObject(reqJson)
                val urlStr = req.getString("url").trim()
                val url = URL(urlStr)
                val proto = url.protocol.lowercase()
                if (proto != "https" && proto != "http") {
                    return out.put("ok", false).put("error", "Sadece http veya https adresleri desteklenir.").toString()
                }

                val method = req.optString("method", "GET").uppercase()
                val headersObj = req.optJSONObject("headers")
                val bodyStr = if (req.has("body") && !req.isNull("body")) req.getString("body") else null
                val timeoutMs = req.optInt("timeoutMs", 25000).coerceIn(5000, 120000)

                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = timeoutMs
                    readTimeout = timeoutMs
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "OpenCodeMobileAgent/1.0")
                    if (headersObj != null) {
                        val keys = headersObj.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            val v = headersObj.optString(k, "")
                            if (k.isNotEmpty() && v.isNotEmpty()) {
                                setRequestProperty(k, v)
                            }
                        }
                    }
                    if (method != "GET" && method != "HEAD" && bodyStr != null) {
                        doOutput = true
                        outputStream.use { os ->
                            os.write(bodyStr.toByteArray(StandardCharsets.UTF_8))
                            os.flush()
                        }
                    }
                }

                try {
                    val code = conn.responseCode
                    val statusText = conn.responseMessage ?: ""
                    val headersMap = JSONObject()
                    for ((headerName, headerValues) in conn.headerFields) {
                        if (headerName != null && headerValues.isNotEmpty()) {
                            headersMap.put(headerName.lowercase(), headerValues.joinToString(", "))
                        }
                    }
                    val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                    val body = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
                    out.put("ok", true)
                        .put("status", code)
                        .put("statusText", statusText)
                        .put("headers", headersMap)
                        .put("body", body)
                        .toString()
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                out.put("ok", false).put("error", e.message ?: "Ağ isteği hatası").toString()
            }
        }
    }

    inner class AndroidPrefsBridge {

        @JavascriptInterface
        fun getItem(key: String): String? = appPrefs.getString(key, null)

        @JavascriptInterface
        fun setItem(key: String, value: String) {
            appPrefs.edit().putString(key, value).apply()
        }

        @JavascriptInterface
        fun removeItem(key: String) {
            appPrefs.edit().remove(key).apply()
        }

        @JavascriptInterface
        fun clearAll() {
            appPrefs.edit().clear().apply()
        }
    }

    inner class AndroidSystemBridge {

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean) {
            runOnUiThread {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun setAgentRunning(running: Boolean, title: String?) {
            runOnUiThread {
                if (running) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
            try {
                val svcIntent = Intent(this@MainActivity, AgentForegroundService::class.java)
                if (running) {
                    svcIntent.action = AgentForegroundService.ACTION_START
                    svcIntent.putExtra(AgentForegroundService.EXTRA_TITLE, title ?: "Ajanlar çalışıyor...")
                    ContextCompat.startForegroundService(this@MainActivity, svcIntent)
                } else {
                    svcIntent.action = AgentForegroundService.ACTION_STOP
                    stopService(svcIntent)
                }
            } catch (_: Exception) {
                // ignore background start restriction if any
            }
        }
    }
}
