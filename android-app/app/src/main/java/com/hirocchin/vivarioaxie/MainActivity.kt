package com.hirocchin.vivarioaxie

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.textfield.TextInputEditText
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()
    private var launchedCustomTab = false

    private lateinit var tvStatus: TextView
    private lateinit var tvLastSync: TextView
    private lateinit var etAppKey: TextInputEditText
    private lateinit var swAutoOpen: MaterialSwitch

    private val requestNotificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            refreshStatusUi()
            if (granted) {
                WorkScheduler.ensureScheduled(this)
                Toast.makeText(this, "Notificações ativadas!", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(
                    this,
                    "Permita notificações nas Configurações do Android para receber avisos do Jarvis.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        NotificationHelper.ensureChannel(this)

        tvStatus = findViewById(R.id.tvStatus)
        tvLastSync = findViewById(R.id.tvLastSync)
        etAppKey = findViewById(R.id.etAppKey)
        swAutoOpen = findViewById(R.id.swAutoOpen)

        etAppKey.setText(AppPrefs.getAppKey(this))
        swAutoOpen.isChecked = AppPrefs.isAutoOpen(this)

        findViewById<MaterialButton>(R.id.btnOpenVivario).setOnClickListener {
            openVivarioInCustomTab()
        }

        swAutoOpen.setOnCheckedChangeListener { _, checked ->
            AppPrefs.setAutoOpen(this, checked)
        }

        findViewById<MaterialButton>(R.id.btnSaveActivate).setOnClickListener {
            val key = etAppKey.text?.toString()?.trim().orEmpty()
            if (key.length < 8) {
                Toast.makeText(this, "Cole a chave válida gerada por vivarioGerarChaveApp.", Toast.LENGTH_LONG).show()
                return@setOnClickListener
            }
            AppPrefs.setAppKey(this, key)
            AppPrefs.setAutoOpen(this, swAutoOpen.isChecked)
            ensureNotificationPermission()
            WorkScheduler.ensureScheduled(this)
            WorkScheduler.triggerImmediateCheck(this)
            refreshStatusUi()
            Toast.makeText(this, "Chave salva! Monitor de notificações ativo (15 min).", Toast.LENGTH_SHORT).show()
        }

        findViewById<MaterialButton>(R.id.btnTestAlert).setOnClickListener {
            runTestNotification()
        }

        findViewById<MaterialButton>(R.id.btnCheckNow).setOnClickListener {
            runManualPoll()
        }

        if (AppPrefs.getAppKey(this).isNotBlank()) {
            WorkScheduler.ensureScheduled(this)
        }
        refreshStatusUi()

        val openedFromNotification = intent?.getBooleanExtra(NotificationHelper.EXTRA_OPEN_VIVARIO, false) == true
        val openTab = intent?.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB).orEmpty()
        if (openedFromNotification || openTab.isNotBlank()) {
            openVivarioInCustomTab(openTab)
        } else if (savedInstanceState == null && AppPrefs.isAutoOpen(this)) {
            openVivarioInCustomTab()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val openedFromNotification = intent.getBooleanExtra(NotificationHelper.EXTRA_OPEN_VIVARIO, false)
        val openTab = intent.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB).orEmpty()
        val isLauncherTap = intent.action == Intent.ACTION_MAIN
        if (openedFromNotification || openTab.isNotBlank() || (isLauncherTap && AppPrefs.isAutoOpen(this))) {
            openVivarioInCustomTab(openTab)
        }
    }

    override fun onRestart() {
        super.onRestart()
        // If user returned from Custom Tab via Back button, show settings screen;
        // if user left to Home screen and tapped app icon again, open Vivário directly!
        if (!launchedCustomTab && AppPrefs.isAutoOpen(this)) {
            openVivarioInCustomTab()
        }
    }

    override fun onResume() {
        super.onResume()
        launchedCustomTab = false
        refreshStatusUi()
    }

    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !NotificationHelper.canNotify(this)) {
            requestNotificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun refreshStatusUi() {
        val hasKey = AppPrefs.getAppKey(this).isNotBlank()
        val hasPerm = NotificationHelper.canNotify(this)
        tvStatus.text = when {
            !hasKey -> "Pendente: cole a chave de vivarioGerarChaveApp para ligar as notificações nativas."
            !hasPerm -> "Chave salva, mas falta permitir notificações neste aparelho. Toque em Salvar e ativar."
            else -> "Ativo! O app verifica novos alertas do Jarvis a cada 15 min direto no seu Apps Script."
        }
        tvLastSync.text = "Última verificação: ${AppPrefs.getLastSync(this)}"
    }

    private fun runTestNotification() {
        val key = etAppKey.text?.toString()?.trim().orEmpty().ifBlank { AppPrefs.getAppKey(this) }
        if (key.length < 8) {
            Toast.makeText(this, "Cole sua chave primeiro.", Toast.LENGTH_SHORT).show()
            return
        }
        AppPrefs.setAppKey(this, key)
        ensureNotificationPermission()
        Toast.makeText(this, "Testando conexão com seu Apps Script...", Toast.LENGTH_SHORT).show()

        executor.execute {
            val res = AlertClient.triggerTestAlert(key)
            val nowStr = SimpleDateFormat("dd/MM HH:mm", Locale("pt", "BR")).format(Date())
            runOnUiThread {
                if (res.ok && res.alerts.isNotEmpty()) {
                    val alert = res.alerts.first()
                    AppPrefs.setLastSeenTs(this, alert.ts)
                    AppPrefs.setLastSync(this, "$nowStr · teste ok")
                    NotificationHelper.showAlert(
                        context = this,
                        idSeed = alert.id.hashCode(),
                        title = alert.title,
                        message = alert.message,
                        highPriority = true
                    )
                    refreshStatusUi()
                    Toast.makeText(this, "Notificação enviada com sucesso!", Toast.LENGTH_SHORT).show()
                } else {
                    val err = if (res.error == "AUTH") "Chave incorreta ou Apps Script desatualizado." else (res.error ?: "Erro desconhecido")
                    AppPrefs.setLastSync(this, "$nowStr · erro: $err")
                    refreshStatusUi()
                    Toast.makeText(this, "Falha no teste: $err", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun runManualPoll() {
        val key = AppPrefs.getAppKey(this)
        if (key.length < 8) {
            Toast.makeText(this, "Salve sua chave primeiro.", Toast.LENGTH_SHORT).show()
            return
        }
        Toast.makeText(this, "Verificando alertas...", Toast.LENGTH_SHORT).show()
        executor.execute {
            val since = AppPrefs.getLastSeenTs(this)
            val res = AlertClient.pollAlerts(key, since)
            val nowStr = SimpleDateFormat("dd/MM HH:mm", Locale("pt", "BR")).format(Date())
            runOnUiThread {
                if (res.ok) {
                    var maxTs = since
                    for (alert in res.alerts) {
                        if (alert.ts > maxTs) maxTs = alert.ts
                        NotificationHelper.showAlert(
                            context = this,
                            idSeed = alert.id.hashCode(),
                            title = alert.title,
                            message = alert.message,
                            highPriority = alert.priority == "high",
                            kind = alert.kind,
                            blockId = alert.blockId,
                            openTab = alert.openTab
                        )
                    }
                    if (maxTs > since) AppPrefs.setLastSeenTs(this, maxTs)
                    val label = if (res.alerts.isEmpty()) "nenhum alerta pendente" else "${res.alerts.size} alerta(s) exibido(s)"
                    AppPrefs.setLastSync(this, "$nowStr · $label")
                    refreshStatusUi()
                    Toast.makeText(this, "Verificado: $label", Toast.LENGTH_SHORT).show()
                } else {
                    AppPrefs.setLastSync(this, "$nowStr · erro: ${res.error}")
                    refreshStatusUi()
                    Toast.makeText(this, "Erro: ${res.error}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun openVivarioInCustomTab(openTab: String = "") {
        launchedCustomTab = true
        val targetUrl = if (openTab.isNotBlank()) {
            "${AppPrefs.VIVARIO_URL}?open=${Uri.encode(openTab)}"
        } else {
            AppPrefs.VIVARIO_URL
        }
        val uri = Uri.parse(targetUrl)
        try {
            val colorParams = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(ContextCompat.getColor(this, R.color.bg_dark))
                .setNavigationBarColor(ContextCompat.getColor(this, R.color.bg_dark))
                .build()
            val tabsIntent = CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(colorParams)
                .setShowTitle(false)
                .setUrlBarHidingEnabled(true)
                .build()
            tabsIntent.launchUrl(this, uri)
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        }
    }
}
