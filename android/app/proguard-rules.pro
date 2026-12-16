# The web page calls these methods through window.BonitaaApp.
-keepclassmembers class com.bonitaa.crm.AppBridge {
    @android.webkit.JavascriptInterface <methods>;
}
