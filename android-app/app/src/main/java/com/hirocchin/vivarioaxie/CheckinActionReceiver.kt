package com.hirocchin.vivarioaxie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import java.util.concurrent.Executors

class CheckinActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val blockId = intent.getStringExtra(EXTRA_BLOCK_ID).orEmpty()
        val status = intent.getStringExtra(EXTRA_STATUS).orEmpty().ifBlank { "done_ideal" }
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0)

        if (notifId != 0) {
            NotificationManagerCompat.from(context).cancel(notifId)
        }

        val appKey = AppPrefs.getAppKey(context)
        if (appKey.length < 8 || blockId.isBlank()) return

        val pendingResult = goAsync()
        val appCtx = context.applicationContext
        Executors.newSingleThreadExecutor().execute {
            try {
                val ok = AlertClient.submitQuickCheckin(appKey, blockId, status)
                val label = if (status == "done_min") "Piso Mínimo" else "Meta Ideal"
                val msg = if (ok) "Vivário: $label registrado!" else "Falha ao registrar check-in."
                Handler(Looper.getMainLooper()).post {
                    Toast.makeText(appCtx, msg, Toast.LENGTH_SHORT).show()
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_QUICK_CHECKIN = "com.hirocchin.vivarioaxie.ACTION_QUICK_CHECKIN"
        const val EXTRA_BLOCK_ID = "block_id"
        const val EXTRA_STATUS = "status"
        const val EXTRA_NOTIF_ID = "notif_id"
    }
}
