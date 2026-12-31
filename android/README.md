# OpenCode Android APK (Gömülü Linux/proot + SAF + USB OTG)

Bu klasör, mevcut web uygulamasını **bozmadan** gerçek Android **Storage Access Framework (SAF)**, **USB OTG Seri Port** ve **gömülü Ubuntu 24.04 + `proot`** desteğiyle saran hazır Android (Kotlin) projesini içerir.

## İçerdiği Yerel Android Özellikleri
1. **Telefon Hafızası ve Harici USB Bellek (SAF):**
   - `ActivityResultContracts.OpenDocumentTree()` ile açılışta klasör veya USB OTG bellek seçimi
   - `takePersistableUriPermission` ile kalıcı okuma/yazma izni
   - `DocumentFile` üzerinden tüm ajanların (`Orchestrator`, `Coder`, `Reviewer`) doğrudan okuma, yazma, düzenleme, silme ve listeleme yapması
2. **USB Host / Seri Port (`UsbManager` & Arduino / ESP32):**
   - `AndroidManifest.xml` içinde `android.hardware.usb.host` (`required="false"`), `ACTION_USB_DEVICE_ATTACHED` ve `device_filter.xml` (Arduino, ESP32, CH340, CP210x, FTDI, Pico, STM32)
   - `UsbSerialManager.kt`: `BroadcastReceiver` (takma/çıkarma ve izin), `PendingIntent` sistem izin diyaloğu ve `usb-serial-for-android` ile canlı seri port iletişimi
   - Ajan araçları: `listUsbDevices`, `sendUsbCommand(data, baudRate)`, `readUsbSerial`
3. **Gömülü Linux (`Ubuntu 24.04 ARM64` + `proot`):**
   - Termux kurmadan uygulama içinde çalışan `UbuntuRuntime.kt` (`libproot.so` + `libtalloc.so.2` GitHub Actions tarafından otomatik olarak `jniLibs/arm64-v8a/` içine eklenir)
   - Komut çalıştırmadan önce seçili SAF klasörünü `/workspace` içine eşitler, işlem bitince değişiklikleri geri kaydeder

## APK Oluşturma (Önerilen — GitHub Actions)
1. Projeyi GitHub deponuza aktarın.
2. **Actions → Build Android APK → Run workflow** butonuna tıklayın.
3. Tamamlandığında **`opencode-android-apk`** dosyasını indirip içindeki `app-debug.apk` dosyasını telefonunuza kurun.

## APK Oluşturma (Android Studio)
1. Kök dizinde:
   ```bash
   npm ci && npx vite build --base=./
   rm -rf android/app/src/main/assets && mkdir -p android/app/src/main/assets
   cp -r dist/* android/app/src/main/assets/
   ```
2. `android/` klasörünü Android Studio ile açıp **Build → Build APK(s)** çalıştırın.
   *(Gömülü `proot` için `arm64-v8a` `libproot.so`, `libproot-loader.so`, `libtalloc.so.2` dosyalarının `android/app/src/main/jniLibs/arm64-v8a/` içinde olması gerekir; GitHub Actions bu adımı otomatik yapar.)*
