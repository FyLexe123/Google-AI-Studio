# Keep JavaScript interface methods callable from WebView
-keepattributes JavascriptInterface
-keepclassmembers class com.opencode.mobile.MainActivity$AndroidSAFBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.opencode.mobile.MainActivity$AndroidUSBBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.opencode.mobile.MainActivity$AndroidLinuxBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.opencode.mobile.MainActivity$AndroidWebBridge {
    @android.webkit.JavascriptInterface <methods>;
}
