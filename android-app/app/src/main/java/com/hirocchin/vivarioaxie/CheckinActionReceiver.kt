package com.hirocchin.vivarioaxie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat

/** Botões do fim da atividade: Fiz ou Não fiz e, depois de Fiz, Menos, Igual ou Mais tempo. */
class CheckinActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra(EXTRA_BLOCK_ID).orEmpty()
        if (key.isBlank()) return
        val status = intent.getStringExtra(EXTRA_STATUS).orEmpty().ifBlank { "done_ideal" }
        val relacao = intent.getStringExtra(EXTRA_RELACAO).orEmpty()
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()

        CheckinWorker.enqueue(context, key, status, relacao)

        if (status == "done_ideal" && relacao.isBlank()) {
            NotificationHelper.showBlockDuration(context, key, title, intent.getIntExtra(EXTRA_MINUTES, 0))
            return
        }
        NotificationManagerCompat.from(context).cancel(key.hashCode())
        val msg = if (status == "not_done") "Anotado, não foi feita." else "Anotado!"
        Toast.makeText(context.applicationContext, msg, Toast.LENGTH_SHORT).show()
    }

    companion object {
        const val ACTION_QUICK_CHECKIN = "com.hirocchin.vivarioaxie.ACTION_QUICK_CHECKIN"
        const val EXTRA_BLOCK_ID = "block_id"
        const val EXTRA_STATUS = "status"
        const val EXTRA_RELACAO = "relacao"
        const val EXTRA_TITLE = "title"
        const val EXTRA_MINUTES = "minutes"
    }
}
