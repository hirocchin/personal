package com.hirocchin.vivarioaxie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import java.util.concurrent.Executors

class DirectReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val results = RemoteInput.getResultsFromIntent(intent)
        val text = results?.getCharSequence(KEY_DIRECT_REPLY)?.toString()?.trim().orEmpty()
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, NotificationHelper.QUICK_PROMPT_NOTIF_ID)
        val blockId = intent.getStringExtra(EXTRA_BLOCK_ID).orEmpty()
        if (text.isBlank()) return

        val appKey = AppPrefs.getAppKey(context)
        if (appKey.length < 8) {
            NotificationHelper.showDirectReplyConfirmation(
                context,
                notifId,
                "Configure sua chave no app Vivário Axie para responder pela barra."
            )
            return
        }

        val pendingResult = goAsync()
        val appCtx = context.applicationContext
        Executors.newSingleThreadExecutor().execute {
            try {
                val res = AlertClient.sendDirectCommand(appKey, text, blockId)
                val msg = if (res.ok) res.reply else "Não foi possível enviar (${res.error ?: "erro"})."
                NotificationHelper.showDirectReplyConfirmation(appCtx, notifId, msg)
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_DIRECT_REPLY = "com.hirocchin.vivarioaxie.ACTION_DIRECT_REPLY"
        const val KEY_DIRECT_REPLY = "key_jarvis_direct_reply"
        const val EXTRA_NOTIF_ID = "notif_id"
        const val EXTRA_BLOCK_ID = "block_id"
    }
}
