package com.hirocchin.vivarioaxie

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.util.concurrent.Executors

class WebViewActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private val executor = Executors.newSingleThreadExecutor()
    private var refreshedOnce = false

    private val voiceLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == Activity.RESULT_OK) {
                val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                val spoken = matches?.firstOrNull()?.trim().orEmpty()
                if (spoken.isNotBlank()) {
                    val quoted = JSONObject.quote(spoken)
                    webView.post {
                        webView.evaluateJavascript("window.__axieVoiceResult && window.__axieVoiceResult($quoted);", null)
                    }
                }
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#0B1611")
        window.navigationBarColor = Color.parseColor("#0B1611")

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B1611"))
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1611"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_DEFAULT
            }
            addJavascriptInterface(AxieJsBridge(), "AxieAndroid")
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    request.grant(request.resources)
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    val host = uri.host.orEmpty()
                    if (host == "hirocchin.github.io") {
                        return false
                    }
                    // External links (e.g. Google Meet or Docs) open in the native app/browser
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                    }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    progressBar.visibility = View.GONE
                    // If session expired inside WebView, silently refresh once via VIVARIO_APP_KEY
                    if (!refreshedOnce && url.contains("hirocchin.github.io/personal/")) {
                        view.evaluateJavascript("localStorage.getItem('dash.session') || ''") { raw ->
                            val clean = raw?.trim()?.trim('"').orEmpty()
                            if (clean.isBlank() && AppPrefs.getAppKey(this@WebViewActivity).length >= 8) {
                                refreshedOnce = true
                                refreshSessionAndReload()
                            }
                        }
                    }
                }
            }
        }

        progressBar = ProgressBar(this).apply {
            isIndeterminate = true
        }

        root.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(
            progressBar,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        )
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        bootTarget(intent?.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB).orEmpty())
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val tab = intent.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB).orEmpty()
        if (tab.isNotBlank()) {
            loadVivarioUrl(tab)
        }
    }

    private fun bootTarget(openTab: String) {
        val existingTok = AppPrefs.getSessionToken(this)
        val appKey = AppPrefs.getAppKey(this)
        if (existingTok.isNotBlank() || appKey.length < 8) {
            loadVivarioUrl(openTab)
            return
        }
        progressBar.visibility = View.VISIBLE
        executor.execute {
            val fresh = AlertClient.createAppSession(appKey)
            if (!fresh.isNullOrBlank()) {
                AppPrefs.setSessionToken(this, fresh)
            }
            runOnUiThread {
                loadVivarioUrl(openTab)
            }
        }
    }

    private fun refreshSessionAndReload() {
        val appKey = AppPrefs.getAppKey(this)
        if (appKey.length < 8) return
        executor.execute {
            val fresh = AlertClient.createAppSession(appKey)
            if (!fresh.isNullOrBlank()) {
                AppPrefs.setSessionToken(this, fresh)
                runOnUiThread {
                    val quoted = JSONObject.quote(fresh)
                    webView.evaluateJavascript("localStorage.setItem('dash.session', $quoted); location.reload();", null)
                }
            }
        }
    }

    private fun loadVivarioUrl(openTab: String) {
        val url = if (openTab.isNotBlank()) {
            "${AppPrefs.VIVARIO_URL}?open=${Uri.encode(openTab)}&apk=1"
        } else {
            "${AppPrefs.VIVARIO_URL}?apk=1"
        }
        webView.loadUrl(url)
    }

    private inner class AxieJsBridge {
        @JavascriptInterface
        fun getSessionToken(): String = AppPrefs.getSessionToken(this@WebViewActivity)

        @JavascriptInterface
        fun startVoiceInput() {
            runOnUiThread {
                try {
                    val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR")
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "Fale com Jarvis e o Conselho...")
                    }
                    voiceLauncher.launch(i)
                } catch (_: Exception) {
                    Toast.makeText(this@WebViewActivity, "Reconhecimento de voz indisponível neste aparelho.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun openAppSettings() {
            runOnUiThread {
                val i = Intent(this@WebViewActivity, MainActivity::class.java).apply {
                    putExtra(MainActivity.EXTRA_OPEN_SETTINGS, true)
                }
                startActivity(i)
            }
        }
    }
}
