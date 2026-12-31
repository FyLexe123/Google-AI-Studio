package com.opencode.mobile

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import com.hoho.android.usbserial.driver.UsbSerialPort
import com.hoho.android.usbserial.driver.UsbSerialProber
import com.hoho.android.usbserial.util.SerialInputOutputManager
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

class UsbSerialManager(
    private val context: Context,
    private val onDevicesChanged: () -> Unit,
    private val onPermissionResult: (deviceName: String, granted: Boolean) -> Unit,
    private val onSerialData: (chunk: String) -> Unit
) : SerialInputOutputManager.Listener {

    private val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
    private val actionPermission = "${context.packageName}.USB_PERMISSION"

    private var activePort: UsbSerialPort? = null
    private var activeDeviceName: String? = null
    private var activeBaudRate: Int = 115200
    private var ioManager: SerialInputOutputManager? = null
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val serialBuffer = StringBuilder()

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            when (intent.action) {
                actionPermission -> {
                    val device: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
                    }
                    val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                    val devName = device?.deviceName ?: ""
                    onPermissionResult(devName, granted)
                    onDevicesChanged()
                }
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    onDevicesChanged()
                }
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    val device: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
                    }
                    if (device?.deviceName == activeDeviceName) {
                        disconnect()
                    }
                    onDevicesChanged()
                }
            }
        }
    }

    fun register() {
        val filter = IntentFilter().apply {
            addAction(actionPermission)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(usbReceiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            context.registerReceiver(usbReceiver, filter)
        }
    }

    fun unregister() {
        disconnect()
        try {
            context.unregisterReceiver(usbReceiver)
        } catch (_: Exception) {
            // already unregistered
        }
        ioExecutor.shutdownNow()
    }

    private fun toHex4(v: Int): String = "0x${v.toString(16).uppercase().padStart(4, '0')}"

    fun listUsbDevicesJson(): String {
        val arr = JSONArray()
        val driversByDevice = UsbSerialProber.getDefaultProber()
            .findAllDrivers(usbManager)
            .associateBy { it.device.deviceName }

        for ((name, device) in usbManager.deviceList) {
            val driver = driversByDevice[name]
            val obj = JSONObject()
                .put("id", name)
                .put("name", device.productName ?: driver?.javaClass?.simpleName ?: "USB Cihazı")
                .put("manufacturer", device.manufacturerName ?: "")
                .put("vendorId", device.vendorId)
                .put("productId", device.productId)
                .put("vidHex", toHex4(device.vendorId))
                .put("pidHex", toHex4(device.productId))
                .put("hasPermission", usbManager.hasPermission(device))
                .put("connected", name == activeDeviceName && activePort != null)
                .put("baudRate", activeBaudRate)
                .put("driverName", driver?.javaClass?.simpleName ?: "Genel USB")
            arr.put(obj)
        }
        return arr.toString()
    }

    fun getConnectedDeviceJson(): String? {
        val devName = activeDeviceName ?: return null
        val device = usbManager.deviceList[devName] ?: return null
        return JSONObject()
            .put("id", devName)
            .put("name", device.productName ?: "USB Seri Cihazı")
            .put("vendorId", device.vendorId)
            .put("productId", device.productId)
            .put("vidHex", toHex4(device.vendorId))
            .put("pidHex", toHex4(device.productId))
            .put("hasPermission", usbManager.hasPermission(device))
            .put("connected", activePort != null)
            .put("baudRate", activeBaudRate)
            .toString()
    }

    fun requestPermission(deviceName: String) {
        val device = usbManager.deviceList[deviceName] ?: return
        if (usbManager.hasPermission(device)) {
            onPermissionResult(deviceName, true)
            return
        }
        val intent = Intent(actionPermission).apply {
            setPackage(context.packageName)
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pendingIntent = PendingIntent.getBroadcast(context, 0, intent, flags)
        usbManager.requestPermission(device, pendingIntent)
    }

    fun connect(deviceName: String, baudRate: Int): Boolean {
        val device = usbManager.deviceList[deviceName] ?: return false
        if (!usbManager.hasPermission(device)) return false

        val driver = UsbSerialProber.getDefaultProber().probeDevice(device) ?: return false
        val connection = usbManager.openDevice(device) ?: return false

        return try {
            disconnect()
            val port = driver.ports.firstOrNull() ?: return false
            port.open(connection)
            port.setParameters(
                baudRate,
                8,
                UsbSerialPort.STOPBITS_1,
                UsbSerialPort.PARITY_NONE
            )
            port.setDTR(true)
            port.setRTS(true)

            activePort = port
            activeDeviceName = deviceName
            activeBaudRate = baudRate

            ioManager = SerialInputOutputManager(port, this).also {
                ioExecutor.submit(it)
            }
            onDevicesChanged()
            true
        } catch (_: Exception) {
            disconnect()
            false
        }
    }

    fun disconnect() {
        try {
            ioManager?.listener = null
            ioManager?.stop()
        } catch (_: Exception) {
            // ignore
        }
        ioManager = null
        try {
            activePort?.close()
        } catch (_: Exception) {
            // ignore
        }
        activePort = null
        activeDeviceName = null
    }

    fun sendCommandJson(data: String, baudRate: Int): String {
        val port = activePort ?: return JSONObject()
            .put("ok", false)
            .put("error", "Bağlı USB seri cihaz yok.")
            .toString()

        return try {
            if (baudRate > 0 && baudRate != activeBaudRate) {
                activeBaudRate = baudRate
                port.setParameters(baudRate, 8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE)
            }
            val text = if (data.endsWith("\n")) data else "$data\n"
            val bytes = text.toByteArray(StandardCharsets.UTF_8)
            port.write(bytes, 2000)
            JSONObject()
                .put("ok", true)
                .put("bytesSent", bytes.size)
                .toString()
        } catch (e: Exception) {
            JSONObject()
                .put("ok", false)
                .put("error", e.message ?: "Seri yazma hatası")
                .toString()
        }
    }

    fun readSerialBuffer(): String {
        synchronized(serialBuffer) {
            val out = serialBuffer.toString()
            serialBuffer.setLength(0)
            return out
        }
    }

    override fun onNewData(data: ByteArray) {
        val chunk = String(data, StandardCharsets.UTF_8)
        synchronized(serialBuffer) {
            serialBuffer.append(chunk)
            if (serialBuffer.length > 32000) {
                serialBuffer.delete(0, serialBuffer.length - 32000)
            }
        }
        onSerialData(chunk)
    }

    override fun onRunError(e: Exception) {
        disconnect()
        onDevicesChanged()
    }
}
