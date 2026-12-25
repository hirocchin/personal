package com.hirocchin.vivarioaxie

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat

object NotificationHelper {
    const val CHANNEL_ID = "vivario_axie_alerts"
    const val EXTRA_OPEN_VIVARIO = "open_vivario"
    const val EXTRA_OPEN_TAB = "open_tab"
    const val QUICK_PROMPT_NOTIF_ID = 90421

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Axie Agenda · Conselho",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Avisos de rotina, conflitos de agenda e ajustes do Jarvis"
            enableVibration(true)
        }
        manager.createNotificationChannel(channel)
    }

    fun canNotify(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    @SuppressLint("MissingPermission")
    fun showAlert(
        context: Context,
        idSeed: Int,
        title: String,
        message: String,
        highPriority: Boolean,
        openTab: String = ""
    ) {
        if (!canNotify(context)) return
        ensureChannel(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_VIVARIO, true)
            if (openTab.isNotBlank()) putExtra(EXTRA_OPEN_TAB, openTab)
        }

        val pendingIntent = PendingIntent.getActivity(
            context,
            idSeed,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val largeIcon = BitmapFactory.decodeResource(context.resources, R.drawable.silvia_icon)

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_axie)
            .setLargeIcon(largeIcon)
            .setContentTitle(title.ifBlank { "Axie Agenda" })
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setPriority(if (highPriority) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        // Inline Direct Reply ("Responder") on every notification -> talks to Jarvis without opening the app!
        builder.addAction(buildDirectReplyAction(context, idSeed, "Responder"))

        NotificationManagerCompat.from(context).notify(idSeed, builder.build())
    }

    /** Mostra o que veio do servidor e atualiza os alarmes de fim. Devolve o horário do aviso mais novo. */
    fun deliver(context: Context, res: PollResult, since: Long): Long {
        var maxTs = since
        for (alert in res.alerts) {
            if (alert.ts > maxTs) maxTs = alert.ts
            if (alert.kind == "block_checkin" && alert.blockId.isNotBlank()) {
                // Reserva para atividade criada em cima da hora. Se o alarme do celular já perguntou, não repete
                if (BlockAlarms.isHandled(context, alert.blockId, alert.ts - 20 * 60_000L)) continue
                BlockAlarms.markHandled(context, alert.blockId, alert.ts)
                val end = BlockAlarms.find(context, alert.blockId)
                val name = end?.title ?: alert.title.removePrefix("Terminou: ").removeSuffix("?")
                showBlockEnd(context, alert.blockId, name, end?.minutes ?: 0)
                continue
            }
            showAlert(context, alert.id.hashCode(), alert.title, alert.message, alert.priority == "high", alert.openTab)
        }
        res.ends?.let { BlockAlarms.sync(context, it) }
        return maxTs
    }

    /** Fim da atividade. Título, botões Fiz e Não fiz, e Responder para escrever o tempo. */
    fun showBlockEnd(context: Context, key: String, title: String, minutes: Int) {
        val planned = if (minutes > 0) " Estava planejada para ${formatMinutes(minutes)}." else ""
        notifyBlock(
            context, key, "Terminou: $title?", "Você fez?$planned",
            listOf(
                checkinAction(context, key, title, minutes, "Fiz", "done_ideal", ""),
                checkinAction(context, key, title, minutes, "Não fiz", "not_done", ""),
                buildDirectReplyAction(context, key.hashCode(), "Responder", key)
            )
        )
    }

    /** Segundo passo, depois de Fiz. O Android mostra no máximo três botões. */
    fun showBlockDuration(context: Context, key: String, title: String, minutes: Int) {
        val planned = if (minutes > 0) " em relação a ${formatMinutes(minutes)}" else ""
        notifyBlock(
            context, key, "$title: quanto tempo levou?", "Menos, igual ou mais$planned?",
            listOf(
                checkinAction(context, key, title, minutes, "Menos", "done_ideal", "menos"),
                checkinAction(context, key, title, minutes, "Igual", "done_ideal", "igual"),
                checkinAction(context, key, title, minutes, "Mais", "done_ideal", "mais")
            )
        )
    }

    private fun formatMinutes(m: Int): String =
        if (m < 60) "$m min" else "${m / 60}h" + (if (m % 60 > 0) (m % 60).toString().padStart(2, '0') else "")

    @SuppressLint("MissingPermission")
    private fun notifyBlock(context: Context, key: String, title: String, text: String, actions: List<NotificationCompat.Action>) {
        if (!canNotify(context)) return
        ensureChannel(context)
        val id = key.hashCode()
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_VIVARIO, true)
            putExtra(EXTRA_OPEN_TAB, "hoje")
        }
        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_axie)
            .setLargeIcon(BitmapFactory.decodeResource(context.resources, R.drawable.silvia_icon))
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(
                PendingIntent.getActivity(context, id, openIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            )
        actions.forEach { builder.addAction(it) }
        NotificationManagerCompat.from(context).notify(id, builder.build())
    }

    private fun checkinAction(
        context: Context, key: String, title: String, minutes: Int, label: String, status: String, relacao: String
    ): NotificationCompat.Action {
        val intent = Intent(context, CheckinActionReceiver::class.java).apply {
            action = CheckinActionReceiver.ACTION_QUICK_CHECKIN
            putExtra(CheckinActionReceiver.EXTRA_BLOCK_ID, key)
            putExtra(CheckinActionReceiver.EXTRA_STATUS, status)
            putExtra(CheckinActionReceiver.EXTRA_RELACAO, relacao)
            putExtra(CheckinActionReceiver.EXTRA_TITLE, title)
            putExtra(CheckinActionReceiver.EXTRA_MINUTES, minutes)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            "$key/$status/$relacao".hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Action.Builder(0, label, pi).build()
    }

    private fun buildDirectReplyAction(context: Context, idSeed: Int, buttonLabel: String, blockId: String = ""): NotificationCompat.Action {
        val replyIntent = Intent(context, DirectReplyReceiver::class.java).apply {
            action = DirectReplyReceiver.ACTION_DIRECT_REPLY
            putExtra(DirectReplyReceiver.EXTRA_NOTIF_ID, idSeed)
            putExtra(DirectReplyReceiver.EXTRA_BLOCK_ID, blockId)
        }
        val replyFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val replyPi = PendingIntent.getBroadcast(
            context,
            idSeed * 31 + 7,
            replyIntent,
            replyFlags
        )
        val remoteInput = RemoteInput.Builder(DirectReplyReceiver.KEY_DIRECT_REPLY)
            .setLabel(if (blockId.isBlank()) "Fale com Jarvis ou adicione tarefa..." else "Ex.: fiz, 1h20 / levou mais / não fiz")
            .build()

        return NotificationCompat.Action.Builder(0, buttonLabel, replyPi)
            .addRemoteInput(remoteInput)
            .setAllowGeneratedReplies(true)
            .build()
    }

    @SuppressLint("MissingPermission")
    fun showQuickPrompt(context: Context) {
        if (!canNotify(context)) return
        ensureChannel(context)
        val largeIcon = BitmapFactory.decodeResource(context.resources, R.drawable.silvia_icon)
        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_axie)
            .setLargeIcon(largeIcon)
            .setContentTitle("Jarvis · Comando Rápido")
            .setContentText("Toque em Responder para falar com Jarvis, anotar tarefa ou lançar horas.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .addAction(buildDirectReplyAction(context, QUICK_PROMPT_NOTIF_ID, "Responder"))
        NotificationManagerCompat.from(context).notify(QUICK_PROMPT_NOTIF_ID, builder.build())
    }

    fun showDirectReplyConfirmation(context: Context, idSeed: Int, replyText: String) =
        showReplyStatus(context, idSeed, "Jarvis respondeu", replyText)

    /** Atualiza a própria notificação respondida. É isso que faz o Android parar de mostrar o carregando. */
    @SuppressLint("MissingPermission")
    fun showReplyStatus(context: Context, idSeed: Int, title: String, replyText: String, silent: Boolean = false) {
        if (!canNotify(context)) return
        ensureChannel(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_VIVARIO, true)
            putExtra(EXTRA_OPEN_TAB, "chat")
        }
        val openPi = PendingIntent.getActivity(
            context,
            idSeed + 99,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val largeIcon = BitmapFactory.decodeResource(context.resources, R.drawable.silvia_icon)
        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_axie)
            .setLargeIcon(largeIcon)
            .setContentTitle(title)
            .setSilent(silent)
            .setContentText(replyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(replyText))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(openPi)
        NotificationManagerCompat.from(context).notify(idSeed, builder.build())
    }
}
