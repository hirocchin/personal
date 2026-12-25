package com.hirocchin.vivarioaxie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput

/**
 * Recebe o texto escrito na notificação. O Android encerra um receptor que passa de uns 10 segundos, e a resposta
 * do Jarvis costuma levar mais que isso, então aqui só se guarda a mensagem. Quem envia é o DirectReplyWorker.
 */
class DirectReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_DIRECT_REPLY)?.toString()?.trim().orEmpty()
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, NotificationHelper.QUICK_PROMPT_NOTIF_ID)
        val blockId = intent.getStringExtra(EXTRA_BLOCK_ID).orEmpty()

        // A notificação só para de carregar quando é atualizada, então todo caminho daqui atualiza
        if (text.isBlank()) {
            NotificationHelper.showReplyStatus(context, notifId, "Jarvis", "A mensagem chegou vazia. Escreva de novo.")
            return
        }
        if (AppPrefs.getAppKey(context).length < 8) {
            NotificationHelper.showReplyStatus(context, notifId, "Jarvis", "Configure sua chave no app Axie Agenda para responder pela barra.")
            return
        }
        NotificationHelper.showReplyStatus(context, notifId, "Enviando ao Jarvis", "\"$text\"", silent = true)
        DirectReplyWorker.enqueue(context, text, notifId, blockId)
    }

    companion object {
        const val ACTION_DIRECT_REPLY = "com.hirocchin.vivarioaxie.ACTION_DIRECT_REPLY"
        const val KEY_DIRECT_REPLY = "key_jarvis_direct_reply"
        const val EXTRA_NOTIF_ID = "notif_id"
        const val EXTRA_BLOCK_ID = "block_id"
    }
}
