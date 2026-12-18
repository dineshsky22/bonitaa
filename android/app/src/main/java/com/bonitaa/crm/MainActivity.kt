package com.bonitaa.crm

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class BonitaaApp : Application() {
    override fun onCreate() {
        super.onCreate()
        CallSync.schedule(this)
    }
}

/**
 * The app shows the CRM's own web pages. On top of that it places calls through the phone's dialer
 * (so the phone's automatic call recording works) and syncs lead calls and their recordings to the CRM.
 */
class MainActivity : Activity() {
    private var web: WebView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var askedPermissions = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        keepClearOfSystemBars()
        val server = Prefs.server(this) ?: BuildConfig.DEFAULT_SERVER.ifBlank { null }
        if (server == null) showSetup(null) else showWeb(server)
    }

    /** Android 15 draws apps behind the status bar, navigation bar and keyboard; pad the content so nothing is hidden. */
    private fun keepClearOfSystemBars() {
        val content = findViewById<ViewGroup>(android.R.id.content)
        content.setBackgroundColor(Color.WHITE)
        WindowCompat.getInsetsController(window, content).apply {
            isAppearanceLightStatusBars = android.os.Build.VERSION.SDK_INT >= 35 // older versions keep the dark bar from the theme
            isAppearanceLightNavigationBars = true
        }
        ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    /* ------------------------------ setup screen ------------------------------ */

    fun showSetup(error: String?) {
        web?.let {
            it.destroy()
            web = null
        }
        val pad = (24 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.WHITE)
        }
        box.addView(TextView(this).apply {
            text = getString(R.string.app_name)
            textSize = 26f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#17171B"))
        })
        box.addView(TextView(this).apply {
            text = "Enter the CRM address your manager gave you."
            textSize = 15f
            setPadding(0, pad / 2, 0, pad / 2)
        })
        val input = EditText(this).apply {
            hint = "https://crm.example.com"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            setText(Prefs.server(this@MainActivity) ?: BuildConfig.DEFAULT_SERVER)
        }
        box.addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        if (error != null) {
            box.addView(TextView(this).apply {
                text = error
                setTextColor(Color.parseColor("#B0233A"))
                setPadding(0, pad / 3, 0, 0)
            })
        }
        box.addView(Button(this).apply {
            text = "Continue"
            setOnClickListener {
                val url = normalize(input.text.toString())
                if (url == null) {
                    Toast.makeText(this@MainActivity, "Enter the CRM address", Toast.LENGTH_SHORT).show()
                } else {
                    Prefs.setServer(this@MainActivity, url)
                    showWeb(url)
                }
            }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = pad / 2 })
        setContentView(box)
    }

    private fun normalize(raw: String): String? {
        var s = raw.trim().trimEnd('/')
        if (s.isEmpty()) return null
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "https://$s"
        return if (Uri.parse(s).host.isNullOrBlank()) null else s
    }

    /* ------------------------------ the CRM pages ------------------------------ */

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWeb(url: String) {
        val serverHost = Uri.parse(url).host
        val view = WebView(this)
        web = view
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.userAgentString = view.settings.userAgentString + " BonitaaCrmApp/" + BuildConfig.VERSION_NAME
        view.addJavascriptInterface(AppBridge(this), "BonitaaApp")
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                return when {
                    uri.scheme == "tel" -> {
                        placeCall(uri)
                        true
                    }
                    (uri.scheme == "http" || uri.scheme == "https") && uri.host == serverHost -> false
                    else -> {
                        openOutside(uri)
                        true
                    }
                }
            }

            override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showSetup("Could not open $url (${error.description}). Check the address and the internet.")
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    startActivityForResult(params.createIntent(), REQ_FILE)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }
        }
        setContentView(view)
        view.loadUrl(url)
    }

    private fun placeCall(uri: Uri) {
        val canCall = checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
        try {
            startActivity(Intent(if (canCall) Intent.ACTION_CALL else Intent.ACTION_DIAL, uri))
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_DIAL, uri))
        }
    }

    private fun openOutside(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show()
        }
    }

    /** Called once the web page has signed in: ask for the phone permissions, then sync. */
    fun onSignedIn() {
        val wanted = listOf(Manifest.permission.READ_CALL_LOG, Manifest.permission.CALL_PHONE, CallRecordings.PERMISSION)
            .filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (wanted.isNotEmpty() && !askedPermissions) {
            askedPermissions = true
            requestPermissions(wanted.toTypedArray(), REQ_PERMISSIONS)
        } else {
            CallSync.runAsync(this)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_PERMISSIONS) {
            if (!CallSync.permitted(this)) {
                Toast.makeText(this, "Allow Call logs so your lead calls reach the CRM", Toast.LENGTH_LONG).show()
            }
            CallSync.runAsync(this)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
        }
    }

    override fun onResume() {
        super.onResume()
        // Back from a call: send it now, and once more when the recorder has saved the file.
        if (Prefs.token(this) != null) {
            CallSync.runAsync(this)
            CallSync.scheduleSoon(this)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val v = web
        if (v != null && v.canGoBack()) v.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        super.onDestroy()
    }

    companion object {
        private const val REQ_PERMISSIONS = 1
        private const val REQ_FILE = 2
    }
}

/** Methods the CRM web page can call as window.BonitaaApp.*. Only the CRM's own pages load in the app. */
class AppBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun setToken(token: String?) {
        val t = token?.takeIf { it.isNotBlank() }
        Prefs.setToken(activity, t)
        if (t != null) activity.runOnUiThread { activity.onSignedIn() }
    }

    @JavascriptInterface
    fun syncNow() = CallSync.runAsync(activity)

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun changeServer() = activity.runOnUiThread { activity.showSetup(null) }
}
