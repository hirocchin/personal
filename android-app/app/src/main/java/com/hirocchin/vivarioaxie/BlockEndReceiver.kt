package com.hirocchin.vivarioaxie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Toca no fim da atividade e pergunta se ela foi feita. */
class BlockEndReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra(EXTRA_KEY).orEmpty()
        val end = BlockAlarms.find(context, key) ?: return // saiu da agenda
        if (BlockAlarms.isHandled(context, key, end.ts)) return
        BlockAlarms.markHandled(context, key, end.ts)
        NotificationHelper.showBlockEnd(context, key, end.title, end.minutes)
        WorkScheduler.triggerImmediateCheck(context) // aproveita para buscar os próximos horários
    }

    companion object {
        const val ACTION_BLOCK_END = "com.hirocchin.vivarioaxie.ACTION_BLOCK_END"
        const val EXTRA_KEY = "key"
    }
}
