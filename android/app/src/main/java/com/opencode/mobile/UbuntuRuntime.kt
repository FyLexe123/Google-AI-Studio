package com.opencode.mobile

import android.content.Context
import android.net.Uri
import android.system.Os
import androidx.documentfile.provider.DocumentFile
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

/**
 * Embedded Linux (Ubuntu 24.04 ARM64) + proot runtime inside Android app-private storage.
 * Includes a full bootstrap wizard step that installs python3, gcc, and node locally via apt.
 */
class UbuntuRuntime(private val context: Context) {

    private val ubuntuUrl =
        "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.4-base-arm64.tar.gz"
    private val rootDir = File(context.filesDir, "ubuntu_rootfs")
    private val tarFile = File(context.cacheDir, "ubuntu-base-24.04.4-base-arm64.tar.gz")
    private val readyMarker = File(rootDir, ".opencode_ubuntu_ready")
    private val toolchainMarker = File(rootDir, ".opencode_toolchain_ready")
    private val prootTmpDir = File(context.cacheDir, "proot_tmp")

    @Volatile private var installing = false
    @Volatile private var progress = 0
    @Volatile private var progressText = ""
    @Volatile private var lastError: String? = null
    private val logBuilder = StringBuilder()

    private fun appendLog(line: String) {
        synchronized(logBuilder) {
            logBuilder.append(line).append('\n')
            if (logBuilder.length > 16000) {
                logBuilder.delete(0, logBuilder.length - 16000)
            }
        }
    }

    private fun getLogSnapshot(): String {
        synchronized(logBuilder) {
            return logBuilder.toString()
        }
    }

    private fun ensureNativeLibraries(): File {
        val privateLibDir = File(context.filesDir, "lib").apply { mkdirs() }
        val privateBinDir = File(context.filesDir, "bin").apply { mkdirs() }
        val nativeDir = File(context.applicationInfo.nativeLibraryDir)

        // 1. Unpack any termux_arm64 assets if available:
        try {
            val assetManager = context.assets
            val assetFiles = assetManager.list("termux_arm64") ?: emptyArray()
            for (fileName in assetFiles) {
                val target = if (fileName == "libproot.so") File(privateBinDir, fileName) else File(privateLibDir, fileName)
                if (!target.exists() || target.length() == 0L) {
                    assetManager.open("termux_arm64/$fileName").use { input ->
                        FileOutputStream(target).use { output ->
                            input.copyTo(output)
                        }
                    }
                    target.setReadable(true, false)
                    target.setExecutable(true, false)
                }
            }
        } catch (_: Exception) {
            // Assets may not contain termux_arm64
        }

        // 2. Mirror nativeLibraryDir talloc to libtalloc.so.2 and libtalloc.so:
        val nativeTalloc = File(nativeDir, "libtalloc.so")
        val privateTalloc2 = File(privateLibDir, "libtalloc.so.2")
        val privateTalloc = File(privateLibDir, "libtalloc.so")

        if (nativeTalloc.exists()) {
            if (!privateTalloc2.exists() || privateTalloc2.length() != nativeTalloc.length()) {
                try {
                    nativeTalloc.copyTo(privateTalloc2, overwrite = true)
                    privateTalloc2.setReadable(true, false)
                    privateTalloc2.setExecutable(true, false)
                } catch (_: Exception) {}
            }
            if (!privateTalloc.exists() || privateTalloc.length() != nativeTalloc.length()) {
                try {
                    nativeTalloc.copyTo(privateTalloc, overwrite = true)
                    privateTalloc.setReadable(true, false)
                    privateTalloc.setExecutable(true, false)
                } catch (_: Exception) {}
            }
        } else if (privateTalloc2.exists() && !privateTalloc.exists()) {
            try {
                privateTalloc2.copyTo(privateTalloc, overwrite = true)
                privateTalloc.setReadable(true, false)
                privateTalloc.setExecutable(true, false)
            } catch (_: Exception) {}
        } else if (privateTalloc.exists() && !privateTalloc2.exists()) {
            try {
                privateTalloc.copyTo(privateTalloc2, overwrite = true)
                privateTalloc2.setReadable(true, false)
                privateTalloc2.setExecutable(true, false)
            } catch (_: Exception) {}
        }

        // 3. Mirror android-shmem:
        val nativeShmem = File(nativeDir, "libandroid-shmem.so")
        val privateShmem = File(privateLibDir, "libandroid-shmem.so")
        if (nativeShmem.exists() && (!privateShmem.exists() || privateShmem.length() != nativeShmem.length())) {
            try {
                nativeShmem.copyTo(privateShmem, overwrite = true)
                privateShmem.setReadable(true, false)
                privateShmem.setExecutable(true, false)
            } catch (_: Exception) {}
        }

        // 4. Mirror proot loader:
        val nativeLoader = File(nativeDir, "libproot-loader.so")
        val privateLoader = File(privateLibDir, "libproot-loader.so")
        if (nativeLoader.exists() && (!privateLoader.exists() || privateLoader.length() != nativeLoader.length())) {
            try {
                nativeLoader.copyTo(privateLoader, overwrite = true)
                privateLoader.setReadable(true, false)
                privateLoader.setExecutable(true, false)
            } catch (_: Exception) {}
        }

        return privateLibDir
    }

    private fun getProotBinary(): File? {
        ensureNativeLibraries()
        val nativeProot = File(context.applicationInfo.nativeLibraryDir, "libproot.so")
        if (nativeProot.exists()) {
            if (!nativeProot.canExecute()) {
                try { nativeProot.setExecutable(true, false) } catch (_: Exception) {}
            }
            if (nativeProot.canExecute()) return nativeProot
        }

        val privateProot = File(context.filesDir, "bin/libproot.so")
        if (privateProot.exists()) {
            if (!privateProot.canExecute()) {
                try { privateProot.setExecutable(true, false) } catch (_: Exception) {}
            }
            if (privateProot.canExecute()) return privateProot
        }
        return null
    }

    fun getStatusJson(): String {
        val prootBin = getProotBinary()
        return JSONObject()
            .put("available", true)
            .put("prootInstalled", prootBin != null)
            .put("ubuntuInstalled", readyMarker.exists())
            .put("toolchainReady", toolchainMarker.exists())
            .put("installing", installing)
            .put("progress", if (readyMarker.exists() && !installing) 100 else progress)
            .put("progressText", progressText)
            .put("error", lastError)
            .put("log", getLogSnapshot())
            .toString()
    }

    fun installUbuntuAsync(): Boolean {
        return installAndBootstrapAsync(installPython = true, installGcc = true, installNode = true)
    }

    fun installAndBootstrapAsync(
        installPython: Boolean,
        installGcc: Boolean,
        installNode: Boolean
    ): Boolean {
        if (installing) return true
        installing = true
        progress = 3
        progressText = "Kurulum sihirbazı başlatılıyor..."
        lastError = null
        synchronized(logBuilder) { logBuilder.setLength(0) }

        Thread {
            try {
                if (!readyMarker.exists()) {
                    rootDir.deleteRecursively()
                    rootDir.mkdirs()
                    File(rootDir, "workspace").mkdirs()

                    progress = 5
                    progressText = "Ubuntu 24.04 ARM64 arşivi indiriliyor (~29 MB)..."
                    appendLog("[1/4] Ubuntu 24.04.4 ARM64 rootfs indiriliyor...")

                    val conn = URL(ubuntuUrl).openConnection() as HttpURLConnection
                    conn.connectTimeout = 20000
                    conn.readTimeout = 60000
                    conn.instanceFollowRedirects = true
                    val totalBytes = conn.contentLengthLong.coerceAtLeast(1L)

                    BufferedInputStream(conn.inputStream).use { input ->
                        FileOutputStream(tarFile).use { output ->
                            val buf = ByteArray(32 * 1024)
                            var downloaded = 0L
                            while (true) {
                                val read = input.read(buf)
                                if (read <= 0) break
                                output.write(buf, 0, read)
                                downloaded += read
                                progress = (5 + ((downloaded * 35) / totalBytes)).toInt().coerceIn(5, 40)
                            }
                        }
                    }
                    conn.disconnect()
                    appendLog("[1/4] İndirme tamamlandı.")

                    progress = 42
                    progressText = "Ubuntu dosya sistemi çıkartılıyor..."
                    appendLog("[2/4] Arşiv çıkartılıyor...")
                    extractTarGz(tarFile, rootDir)
                    tarFile.delete()

                    progress = 62
                    progressText = "Ağ (DNS) ve çalışma alanı yapılandırılıyor..."
                    File(rootDir, "dev").mkdirs()
                    File(rootDir, "proc").mkdirs()
                    File(rootDir, "sys").mkdirs()
                    File(rootDir, "tmp").mkdirs()
                    File(rootDir, ".l2s").mkdirs()
                    File(rootDir, "workspace").mkdirs()
                    applyPosixMode(File(rootDir, "tmp"), 0b001_111_111_111, isDir = true)
                    val etcDir = File(rootDir, "etc").apply { mkdirs() }
                    File(etcDir, "resolv.conf").writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
                    readyMarker.writeText(System.currentTimeMillis().toString())
                    appendLog("[2/4] Ubuntu 24.04 rootfs hazır.")
                } else {
                    appendLog("[1/4] Mevcut Ubuntu 24.04 rootfs bulundu.")
                }

                // Step 3: Bootstrap Python, GCC, Node inside proot
                val pkgs = mutableListOf<String>()
                if (installPython) {
                    pkgs.add("python3")
                    pkgs.add("python3-pip")
                }
                if (installGcc) {
                    pkgs.add("gcc")
                    pkgs.add("g++")
                    pkgs.add("make")
                }
                if (installNode) {
                    pkgs.add("nodejs")
                    pkgs.add("npm")
                }

                if (pkgs.isNotEmpty()) {
                    val prootBin = getProotBinary()
                    if (prootBin == null) {
                        appendLog("[!] libproot.so bulunamadığı için paket kurulumu atlandı (yalnızca rootfs kuruldu).")
                        progress = 100
                        progressText = "Ubuntu rootfs hazır (libproot.so eksik)."
                        installing = false
                        return@Thread
                    }

                    progress = 68
                    progressText = "Geliştirici paketleri kuruluyor: ${pkgs.joinToString(", ")}..."
                    appendLog("[3/4] apt-get update çalıştırılıyor...")

                    val bootstrapScript = buildString {
                        append("export DEBIAN_FRONTEND=noninteractive; ")
                        append("mkdir -p /.l2s /etc/apt/apt.conf.d /var/lib/dpkg/updates /var/lib/dpkg/triggers /var/cache/apt/archives/partial /var/tmp /tmp; ")
                        append("printf 'APT::Sandbox::User \"root\";\\n' > /etc/apt/apt.conf.d/99opencode-proot; ")
                        append("chmod 1777 /tmp /var/tmp 2>/dev/null || true; ")
                        append("rm -f /var/lib/dpkg/lock /var/lib/dpkg/lock-frontend /var/cache/apt/archives/lock 2>/dev/null || true; ")
                        append("dpkg --configure -a || true; ")
                        append("apt-get update -y && ")
                        append("apt-get -f install -y --no-install-recommends && ")
                        append("apt-get -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold install -y --no-install-recommends ca-certificates curl ")
                        append(pkgs.joinToString(" "))
                        append(" && apt-get clean")
                    }

                    val code = runProotInternal(prootBin, bootstrapScript, 300) { line ->
                        appendLog(line)
                        if (line.contains("Setting up") || line.contains("Unpacking")) {
                            if (progress < 94) progress += 1
                        }
                    }

                    if (code == 0) {
                        toolchainMarker.writeText(pkgs.joinToString(","))
                        appendLog("[4/4] Kurulum tamamlandı! python3 / gcc / node kullanıma hazır.")
                        progress = 100
                        progressText = "Ubuntu 24.04 ve araçlar hazır!"
                    } else {
                        appendLog("[!] Paket kurulumu çıkış kodu $code ile tamamlandı.")
                        lastError = "Bazı paketler kurulamadı (kod $code). Ayrıntılar için günlüğü kontrol edin."
                        progress = 95
                        progressText = "Ubuntu hazır; paket kurulumunda uyarı oluştu."
                    }
                } else {
                    appendLog("[4/4] Minimal Ubuntu 24.04 hazır.")
                    progress = 100
                    progressText = "Ubuntu 24.04 (proot) hazır!"
                }

                installing = false
            } catch (e: Exception) {
                val msg = e.message ?: "Ubuntu kurulum hatası"
                lastError = msg
                appendLog("[HATA] $msg")
                progressText = "Kurulum başarısız oldu."
                installing = false
            }
        }.start()
        return true
    }

    fun removeUbuntu(): Boolean {
        return try {
            rootDir.deleteRecursively()
            tarFile.delete()
            installing = false
            progress = 0
            progressText = ""
            lastError = null
            synchronized(logBuilder) { logBuilder.setLength(0) }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun runProotInternal(
        prootBin: File,
        command: String,
        timeoutSeconds: Long,
        onLine: (String) -> Unit
    ): Int {
        val workspaceDir = File(rootDir, "workspace").apply { mkdirs() }
        val l2sDir = File(rootDir, ".l2s").apply { mkdirs() }
        val tmpDir = File(rootDir, "tmp").apply { mkdirs() }
        val devShmDir = File(rootDir, "dev_shm").apply { mkdirs() }
        prootTmpDir.mkdirs()

        val pb = ProcessBuilder(
            prootBin.absolutePath,
            "--link2symlink",
            "--kill-on-exit",
            "-0",
            "-r", rootDir.absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${devShmDir.absolutePath}:/dev/shm",
            "-b", "${tmpDir.absolutePath}:/tmp",
            "-b", "${workspaceDir.absolutePath}:/workspace",
            "-w", "/workspace",
            "/usr/bin/env", "-i",
            "HOME=/root",
            "USER=root",
            "TERM=xterm-256color",
            "LANG=C.UTF-8",
            "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "TMPDIR=/tmp",
            "PYTHONUNBUFFERED=1",
            "DEBIAN_FRONTEND=noninteractive",
            "/bin/sh", "-c", command
        )
        val privateLibDir = ensureNativeLibraries()
        pb.redirectErrorStream(true)
        val env = pb.environment()
        env["PROOT_TMP_DIR"] = prootTmpDir.absolutePath
        env["PROOT_L2S_DIR"] = l2sDir.absolutePath
        env["LD_LIBRARY_PATH"] = "${privateLibDir.absolutePath}:${context.applicationInfo.nativeLibraryDir}"
        val loader = File(context.applicationInfo.nativeLibraryDir, "libproot-loader.so").takeIf { it.exists() }
            ?: File(privateLibDir, "libproot-loader.so").takeIf { it.exists() }
        if (loader != null && loader.exists()) {
            env["PROOT_LOADER"] = loader.absolutePath
        }

        val proc = pb.start()
        BufferedReader(InputStreamReader(proc.inputStream, StandardCharsets.UTF_8)).use { reader ->
            var line: String?
            while (reader.readLine().also { line = it } != null) {
                onLine(line ?: "")
            }
        }
        val finished = proc.waitFor(timeoutSeconds, TimeUnit.SECONDS)
        if (!finished) {
            proc.destroyForcibly()
            return 124
        }
        return proc.exitValue()
    }

    /**
     * Execute a shell command inside embedded Ubuntu 24.04 via proot.
     * Automatically syncs the user's selected SAF folder before & after execution.
     */
    fun exec(command: String, safTreeUriStr: String?): String {
        val prootBin = getProotBinary()
            ?: return JSONObject()
                .put("ok", false)
                .put("output", "Gömülü proot ikili dosyası (libproot.so) bulunamadı. GitHub Actions APK derlemesiyle arm64 proot otomatik paketlenir.")
                .put("exitCode", 1)
                .toString()

        if (!readyMarker.exists()) {
            return JSONObject()
                .put("ok", false)
                .put("output", "Ubuntu 24.04 ortamı henüz kurulmadı. Terminal panelindeki \"Kurulum Sihirbazı\" butonuna dokunun.")
                .put("exitCode", 1)
                .toString()
        }

        val workspaceDir = File(rootDir, "workspace").apply { mkdirs() }
        val safUri = safTreeUriStr?.let { Uri.parse(it) }
        if (safUri != null) {
            syncSafToLocal(safUri, workspaceDir)
        }

        return try {
            val outputBuilder = StringBuilder()
            val code = runProotInternal(prootBin, command, 60) { line ->
                if (outputBuilder.length < 200_000) {
                    outputBuilder.append(line).append('\n')
                }
            }
            if (code == 124) {
                outputBuilder.append("\n[Zaman aşımı: 60 saniye]")
            }

            if (safUri != null) {
                syncLocalToSaf(workspaceDir, safUri)
            }

            JSONObject()
                .put("ok", code == 0)
                .put("output", outputBuilder.toString().ifBlank { if (code == 0) "(Çıktı yok)" else "Hata kodu: $code" })
                .put("exitCode", code)
                .toString()
        } catch (e: Exception) {
            JSONObject()
                .put("ok", false)
                .put("output", "proot çalıştırma hatası: ${e.message}")
                .put("exitCode", 1)
                .toString()
        }
    }

    private fun readFully(inp: InputStream, buf: ByteArray, length: Int): Int {
        var total = 0
        while (total < length) {
            val r = inp.read(buf, total, length - total)
            if (r < 0) break
            total += r
        }
        return total
    }

    private fun drainBytes(inp: InputStream, bytesToDrain: Long) {
        var remaining = bytesToDrain
        val scratch = ByteArray(8192)
        while (remaining > 0) {
            val toRead = minOf(remaining, scratch.size.toLong()).toInt()
            val r = inp.read(scratch, 0, toRead)
            if (r < 0) break
            remaining -= r
        }
    }

    private fun readEntryText(inp: InputStream, size: Long): String {
        val out = ByteArrayOutputStream()
        var remaining = size
        val buf = ByteArray(4096)
        while (remaining > 0) {
            val toRead = minOf(remaining, buf.size.toLong()).toInt()
            val r = inp.read(buf, 0, toRead)
            if (r < 0) break
            out.write(buf, 0, r)
            remaining -= r
        }
        return String(out.toByteArray(), StandardCharsets.UTF_8).trimEnd('\u0000')
    }

    private fun parseTarNumber(buf: ByteArray, offset: Int, length: Int): Long {
        if ((buf[offset].toInt() and 0x80) != 0) {
            // GNU/POSIX base-256 positive integer
            var value = (buf[offset].toInt() and 0x7F).toLong()
            for (i in 1 until length) {
                value = (value shl 8) or (buf[offset + i].toInt() and 0xFF).toLong()
            }
            return value
        }
        val raw = String(buf, offset, length, StandardCharsets.US_ASCII)
            .trim('\u0000', ' ')
        return if (raw.isEmpty()) 0L else raw.toLongOrNull(8) ?: 0L
    }

    private fun parseCString(buf: ByteArray, offset: Int, length: Int): String {
        var end = offset
        val limit = offset + length
        while (end < limit && buf[end] != 0.toByte()) {
            end++
        }
        return String(buf, offset, end - offset, StandardCharsets.UTF_8)
    }

    private fun sanitizeTarPath(raw: String): String {
        return raw.replace('\\', '/')
            .trim()
            .removePrefix("./")
            .trimStart('/')
            .split('/')
            .filter { it.isNotEmpty() && it != "." && it != ".." }
            .joinToString("/")
    }

    private fun applyPosixMode(file: File, mode: Int, isDir: Boolean) {
        val masked = mode and 0xFFF
        val finalMode = if (isDir) (masked or 0b111_000_000) else masked
        if (finalMode > 0) {
            try {
                Os.chmod(file.absolutePath, finalMode)
                return
            } catch (_: Exception) {
                // fallback below
            }
        }
        if ((mode and 0b001_001_001) != 0 || isDir) {
            try {
                file.setExecutable(true, false)
            } catch (_: Exception) {
                // ignore
            }
        }
    }

    private fun extractTarGz(gzFile: File, destDir: File) {
        val destCanonicalPath = destDir.canonicalPath
        GZIPInputStream(BufferedInputStream(FileInputStream(gzFile), 64 * 1024)).use { gis ->
            val header = ByteArray(512)
            var pendingLongName: String? = null
            var pendingLongLink: String? = null
            var pendingPaxPath: String? = null
            var pendingPaxLink: String? = null

            while (true) {
                val readHeader = readFully(gis, header, 512)
                if (readHeader < 512) return
                if (header.all { it == 0.toByte() }) break

                val headerName = parseCString(header, 0, 100)
                val prefix = parseCString(header, 345, 155)
                val fullUstarName = if (prefix.isNotEmpty()) "$prefix/$headerName" else headerName
                val mode = parseTarNumber(header, 100, 8).toInt()
                val size = parseTarNumber(header, 124, 12).coerceAtLeast(0L)
                val typeFlag = header[156].toInt().toChar()
                val headerLinkName = parseCString(header, 157, 100)
                val pad = (512L - (size % 512L)) % 512L

                when (typeFlag) {
                    'L' -> {
                        pendingLongName = readEntryText(gis, size)
                        drainBytes(gis, pad)
                        continue
                    }
                    'K' -> {
                        pendingLongLink = readEntryText(gis, size)
                        drainBytes(gis, pad)
                        continue
                    }
                    'x' -> {
                        val paxText = readEntryText(gis, size)
                        for (line in paxText.split('\n')) {
                            val eq = line.indexOf('=')
                            if (eq > 0) {
                                val space = line.indexOf(' ')
                                if (space in 1 until eq) {
                                    val k = line.substring(space + 1, eq)
                                    val v = line.substring(eq + 1)
                                    if (k == "path") pendingPaxPath = v
                                    if (k == "linkpath") pendingPaxLink = v
                                }
                            }
                        }
                        drainBytes(gis, pad)
                        continue
                    }
                    'g' -> {
                        drainBytes(gis, size + pad)
                        continue
                    }
                }

                val rawPath = pendingPaxPath ?: pendingLongName ?: fullUstarName
                val rawLink = pendingPaxLink ?: pendingLongLink ?: headerLinkName
                pendingLongName = null
                pendingLongLink = null
                pendingPaxPath = null
                pendingPaxLink = null

                val cleanName = sanitizeTarPath(rawPath)
                if (cleanName.isEmpty() || cleanName == "dev" || cleanName.startsWith("dev/")) {
                    drainBytes(gis, size + pad)
                    continue
                }

                val outFile = File(destDir, cleanName)
                val safeTarget = outFile.canonicalPath.let {
                    it == destCanonicalPath || it.startsWith("$destCanonicalPath${File.separator}")
                }
                if (!safeTarget) {
                    drainBytes(gis, size + pad)
                    continue
                }

                when (typeFlag) {
                    '5' -> {
                        outFile.mkdirs()
                        applyPosixMode(outFile, mode, isDir = true)
                        drainBytes(gis, size)
                    }
                    '0', '\u0000' -> {
                        outFile.parentFile?.mkdirs()
                        if (outFile.exists()) {
                            outFile.delete()
                        }
                        FileOutputStream(outFile).use { fos ->
                            var remaining = size
                            val buf = ByteArray(16 * 1024)
                            while (remaining > 0) {
                                val toRead = minOf(remaining, buf.size.toLong()).toInt()
                                val r = gis.read(buf, 0, toRead)
                                if (r < 0) break
                                fos.write(buf, 0, r)
                                remaining -= r
                            }
                        }
                        applyPosixMode(outFile, mode, isDir = false)
                    }
                    '2' -> {
                        drainBytes(gis, size)
                        if (rawLink.isNotEmpty()) {
                            outFile.parentFile?.mkdirs()
                            try {
                                Os.remove(outFile.absolutePath)
                            } catch (_: Exception) {
                                outFile.delete()
                            }
                            try {
                                Os.symlink(rawLink, outFile.absolutePath)
                            } catch (_: Exception) {
                                // ignore unsupported link errors
                            }
                        }
                    }
                    '1' -> {
                        drainBytes(gis, size)
                        val cleanLink = sanitizeTarPath(rawLink)
                        if (cleanLink.isNotEmpty()) {
                            val linkTargetFile = File(destDir, cleanLink)
                            val linkSafe = linkTargetFile.canonicalPath.startsWith("$destCanonicalPath${File.separator}")
                            if (linkSafe && linkTargetFile.exists()) {
                                outFile.parentFile?.mkdirs()
                                if (outFile.exists()) outFile.delete()
                                try {
                                    Os.link(linkTargetFile.absolutePath, outFile.absolutePath)
                                } catch (_: Exception) {
                                    try {
                                        linkTargetFile.copyTo(outFile, overwrite = true)
                                        applyPosixMode(outFile, mode, isDir = false)
                                    } catch (_: Exception) {
                                        // ignore
                                    }
                                }
                            }
                        }
                    }
                    else -> {
                        drainBytes(gis, size)
                    }
                }
                drainBytes(gis, pad)
            }
        }
    }

    private fun syncSafToLocal(treeUri: Uri, localRoot: File) {
        val docRoot = DocumentFile.fromTreeUri(context, treeUri) ?: return
        copyDocRecursive(docRoot, localRoot, 0)
    }

    private val syncIgnoredDirs = setOf(
        "node_modules", ".git", ".opencode", "build", "dist", ".gradle", "__pycache__", ".next", ".venv", "venv", ".cache"
    )

    private fun copyDocRecursive(docDir: DocumentFile, localDir: File, count: Int): Int {
        var total = count
        if (total > 200) return total
        for (child in docDir.listFiles()) {
            val name = child.name ?: continue
            if (child.isDirectory) {
                if (syncIgnoredDirs.contains(name)) continue
                val sub = File(localDir, name).apply { mkdirs() }
                total = copyDocRecursive(child, sub, total)
            } else if (child.isFile && child.length() < 512 * 1024) {
                try {
                    val target = File(localDir, name)
                    context.contentResolver.openInputStream(child.uri)?.use { inp ->
                        FileOutputStream(target).use { out -> inp.copyTo(out) }
                    }
                    total++
                } catch (_: Exception) {
                    // skip
                }
            }
        }
        return total
    }

    private fun syncLocalToSaf(localRoot: File, treeUri: Uri) {
        val docRoot = DocumentFile.fromTreeUri(context, treeUri) ?: return
        pushLocalRecursive(localRoot, docRoot, 0)
    }

    private fun pushLocalRecursive(localDir: File, docDir: DocumentFile, count: Int): Int {
        var total = count
        if (total > 200) return total
        val items = localDir.listFiles() ?: return total
        for (item in items) {
            if (syncIgnoredDirs.contains(item.name)) continue
            if (item.isDirectory) {
                val subDoc = docDir.findFile(item.name) ?: docDir.createDirectory(item.name) ?: continue
                total = pushLocalRecursive(item, subDoc, total)
            } else if (item.isFile && item.length() < 512 * 1024) {
                try {
                    val bytes = item.readBytes()
                    val existing = docDir.findFile(item.name)
                    if (existing != null && existing.isDirectory) continue

                    var written = false
                    if (existing != null && existing.isFile) {
                        for (mode in listOf("rwt", "wt", "w")) {
                            try {
                                val out = context.contentResolver.openOutputStream(existing.uri, mode) ?: continue
                                out.use { it.write(bytes); it.flush() }
                                if (mode != "w" || existing.length() <= bytes.size.toLong()) {
                                    written = true
                                    break
                                }
                            } catch (_: Exception) {
                                // try next mode
                            }
                        }
                        if (!written) {
                            existing.delete()
                        }
                    }

                    if (!written) {
                        val target = docDir.createFile("text/plain", item.name) ?: continue
                        context.contentResolver.openOutputStream(target.uri, "w")?.use { out ->
                            out.write(bytes)
                            out.flush()
                            written = true
                        }
                    }
                    if (written) total++
                } catch (_: Exception) {
                    // skip
                }
            }
        }
        return total
    }
}
