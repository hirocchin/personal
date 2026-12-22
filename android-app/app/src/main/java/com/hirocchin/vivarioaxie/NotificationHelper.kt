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
            "Vivário Axie · Conselho",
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
        kind: String = "info",
        blockId: String = "",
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
            .setContentTitle(title.ifBlank { "Vivário Axie" })
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setPriority(if (highPriority) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        // Direct interactive check-in buttons on Android notification shade ("Feito Ideal" / "Fiz Piso")
        if (kind == "block_checkin" && blockId.isNotBlank()) {
            val idealIntent = Intent(context, CheckinActionReceiver::class.java).apply {
                action = CheckinActionReceiver.ACTION_QUICK_CHECKIN
                putExtra(CheckinActionReceiver.EXTRA_BLOCK_ID, blockId)
                putExtra(CheckinActionReceiver.EXTRA_STATUS, "done_ideal")
                putExtra(CheckinActionReceiver.EXTRA_NOTIF_ID, idSeed)
            }
            val idealPi = PendingIntent.getBroadcast(
                context,
                idSeed * 31 + 1,
                idealIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val minIntent = Intent(context, CheckinActionReceiver::class.java).apply {
                action = CheckinActionReceiver.ACTION_QUICK_CHECKIN
                putExtra(CheckinActionReceiver.EXTRA_BLOCK_ID, blockId)
                putExtra(CheckinActionReceiver.EXTRA_STATUS, "done_min")
                putExtra(CheckinActionReceiver.EXTRA_NOTIF_ID, idSeed)
            }
            val minPi = PendingIntent.getBroadcast(
                context,
                idSeed * 31 + 2,
                minIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            builder.addAction(0, "✓ Ideal", idealPi)
            builder.addAction(0, "⚡ Piso", minPi)
        }

        // Inline Direct Reply ("Responder") on every notification -> talks to Jarvis without opening the app!
        builder.addAction(buildDirectReplyAction(context, idSeed, "Responder"))

        NotificationManagerCompat.from(context).notify(idSeed, builder.build())
    }

    private fun buildDirectReplyAction(context: Context, idSeed: Int, buttonLabel: String): NotificationCompat.Action {
        val replyIntent = Intent(context, DirectReplyReceiver::class.java).apply {
            action = DirectReplyReceiver.ACTION_DIRECT_REPLY
            putExtra(DirectReplyReceiver.EXTRA_NOTIF_ID, idSeed)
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
            .setLabel("Fale com Jarvis ou adicione tarefa...")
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

    @SuppressLint("MissingPermission")
    fun showDirectReplyConfirmation(context: Context, idSeed: Int, replyText: String) {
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
            .setContentTitle("Jarvis respondeu")
            .setContentText(replyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(replyText))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(openPi)
        NotificationManagerCompat.from(context).notify(idSeed, builder.build())
    }
}
