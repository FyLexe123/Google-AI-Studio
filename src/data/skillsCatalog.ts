export interface AgentSkillItem {
  id: string;
  name: string;
  description: string;
  promptSnippet: string;
}

export const BUILTIN_SKILLS: AgentSkillItem[] = [
  {
    id: 'android-arch',
    name: 'android-arch',
    description: 'Android WebView, Kotlin köprüleri, SAF izinleri ve Gradle yapı analizi',
    promptSnippet: '[Yetenek: android-arch] AndroidManifest, WebViewAssetLoader, SAF ve Kotlin native köprülerini denetleyerek çözüm üret.',
  },
  {
    id: 'usb-serial',
    name: 'usb-serial',
    description: 'Arduino, ESP32 ve USB OTG seri port haberleşme hata ayıklama',
    promptSnippet: '[Yetenek: usb-serial] USB OTG seri port bağlantısı, baud rate ve gelen veri akışını inceleyip teşhis et.',
  },
  {
    id: 'deep-debug',
    name: 'deep-debug',
    description: 'Kök neden analizi, stack trace inceleme ve test odaklı hata giderme',
    promptSnippet: '[Yetenek: deep-debug] Hatayı tahmin etmeden önce dosyaları ve logları okuyarak kök nedeni kanıtla, ardından minimal düzeltme uygula.',
  },
  {
    id: 'proot-linux',
    name: 'proot-linux',
    description: 'Gömülü Ubuntu 24.04 ARM64 proot ortamında Python, GCC ve Node çalıştırma',
    promptSnippet: '[Yetenek: proot-linux] Gömülü Ubuntu /workspace ortamında derleme, paket kurulumu ve terminal testleri çalıştır.',
  },
  {
    id: 'ui-craft',
    name: 'ui-craft',
    description: 'Mobil öncelikli sade arayüz, AMOLED kontrast ve dokunmatik ergonomi',
    promptSnippet: '[Yetenek: ui-craft] Sade, taşmasız, yüksek kontrastlı ve mobil dokunmatik hedeflere uygun arayüz kodu yaz.',
  },
  {
    id: 'git-ops',
    name: 'git-ops',
    description: 'GitHub repo çekme, kod farkı inceleme ve temiz sürüm kontrolü',
    promptSnippet: '[Yetenek: git-ops] Değişiklikleri dosya farkları (diff) üzerinden doğrula ve temiz commit/PR özeti hazırla.',
  },
];
