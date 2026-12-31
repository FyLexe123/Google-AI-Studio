package com.opencode.mobile

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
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

    private fun getProotBinary(): File? {
        val candidate = File(context.applicationInfo.nativeLibraryDir, "libproot.so")
        return if (candidate.exists() && candidate.canExecute()) candidate else null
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
                    File(rootDir, "workspace").mkdirs()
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
                        append("apt-get update -y && ")
                        append("apt-get install -y --no-install-recommends ca-certificates curl ")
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
        prootTmpDir.mkdirs()

        val pb = ProcessBuilder(
            prootBin.absolutePath,
            "-0",
            "-r", rootDir.absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${workspaceDir.absolutePath}:/workspace",
            "-w", "/workspace",
            "/usr/bin/env", "-i",
            "HOME=/root",
            "USER=root",
            "TERM=xterm-256color",
            "LANG=C.UTF-8",
            "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "PYTHONUNBUFFERED=1",
            "DEBIAN_FRONTEND=noninteractive",
            "/bin/sh", "-c", command
        )
        pb.redirectErrorStream(true)
        val env = pb.environment()
        env["PROOT_TMP_DIR"] = prootTmpDir.absolutePath
        env["LD_LIBRARY_PATH"] = context.applicationInfo.nativeLibraryDir
        val loader = File(context.applicationInfo.nativeLibraryDir, "libproot-loader.so")
        if (loader.exists()) {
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

    private fun extractTarGz(gzFile: File, destDir: File) {
        val sysTar = listOf("/system/bin/tar", "/system/xbin/tar").firstOrNull { File(it).exists() }
        if (sysTar != null) {
            val pb = ProcessBuilder(
                sysTar, "-xzf", gzFile.absolutePath,
                "-C", destDir.absolutePath,
                "--exclude=dev/*", "--exclude=./dev/*"
            )
            pb.redirectErrorStream(true)
            val proc = pb.start()
            proc.waitFor(120, TimeUnit.SECONDS)
            if (File(destDir, "bin/sh").exists()) return
        }
        GZIPInputStream(BufferedInputStream(FileInputStream(gzFile))).use { gis ->
            val header = ByteArray(512)
            while (true) {
                var readTotal = 0
                while (readTotal < 512) {
                    val r = gis.read(header, readTotal, 512 - readTotal)
                    if (r < 0) return
                    readTotal += r
                }
                if (header.all { it == 0.toByte() }) break
                val name = String(header, 0, 100, StandardCharsets.UTF_8).trimEnd('\u0000')
                val sizeStr = String(header, 124, 12, StandardCharsets.UTF_8).trim('\u0000', ' ')
                val size = if (sizeStr.isEmpty()) 0L else sizeStr.toLong(8)
                val typeFlag = header[156].toInt().toChar()

                val cleanName = name.removePrefix("./")
                if (cleanName.isNotEmpty() && !cleanName.startsWith("dev/")) {
                    val outFile = File(destDir, cleanName)
                    if (outFile.canonicalPath.startsWith(destDir.canonicalPath)) {
                        when (typeFlag) {
                            '5' -> outFile.mkdirs()
                            '0', '\u0000' -> {
                                outFile.parentFile?.mkdirs()
                                FileOutputStream(outFile).use { fos ->
                                    var remaining = size
                                    val buf = ByteArray(8192)
                                    while (remaining > 0) {
                                        val toRead = minOf(remaining, buf.size.toLong()).toInt()
                                        val r = gis.read(buf, 0, toRead)
                                        if (r < 0) break
                                        fos.write(buf, 0, r)
                                        remaining -= r
                                    }
                                }
                                val modeStr = String(header, 100, 8, StandardCharsets.UTF_8).trim('\u0000', ' ')
                                if (modeStr.isNotEmpty()) {
                                    val mode = modeStr.toIntOrNull(8) ?: 0
                                    if ((mode and 0b001000000) != 0) outFile.setExecutable(true, false)
                                }
                            }
                            else -> {
                                var remaining = size
                                val buf = ByteArray(8192)
                                while (remaining > 0) {
                                    val r = gis.read(buf, 0, minOf(remaining, buf.size.toLong()).toInt())
                                    if (r < 0) break
                                    remaining -= r
                                }
                            }
                        }
                    }
                } else {
                    var remaining = size
                    val buf = ByteArray(8192)
                    while (remaining > 0) {
                        val r = gis.read(buf, 0, minOf(remaining, buf.size.toLong()).toInt())
                        if (r < 0) break
                        remaining -= r
                    }
                }
                val pad = (512 - (size % 512)) % 512
                var skipped = 0L
                while (skipped < pad) {
                    val s = gis.skip(pad - skipped)
                    if (s <= 0) break
                    skipped += s
                }
            }
        }
    }

    private fun syncSafToLocal(treeUri: Uri, localRoot: File) {
        val docRoot = DocumentFile.fromTreeUri(context, treeUri) ?: return
        copyDocRecursive(docRoot, localRoot, 0)
    }

    private fun copyDocRecursive(docDir: DocumentFile, localDir: File, count: Int): Int {
        var total = count
        if (total > 200) return total
        for (child in docDir.listFiles()) {
            val name = child.name ?: continue
            if (child.isDirectory) {
                if (name == "node_modules" || name == ".git") continue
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
            if (item.name == "node_modules" || item.name == ".git") continue
            if (item.isDirectory) {
                val subDoc = docDir.findFile(item.name) ?: docDir.createDirectory(item.name) ?: continue
                total = pushLocalRecursive(item, subDoc, total)
            } else if (item.isFile && item.length() < 512 * 1024) {
                try {
                    val target = docDir.findFile(item.name)
                        ?: docDir.createFile("application/octet-stream", item.name) ?: continue
                    context.contentResolver.openOutputStream(target.uri, "wt")?.use { out ->
                        OutputStreamWriter(out, StandardCharsets.UTF_8).use { writer ->
                            writer.write(item.readText(StandardCharsets.UTF_8))
                            writer.flush()
                        }
                    }
                    total++
                } catch (_: Exception) {
                    // skip
                }
            }
        }
        return total
    }
}
