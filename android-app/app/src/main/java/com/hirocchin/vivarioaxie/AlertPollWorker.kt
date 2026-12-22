package com.hirocchin.vivarioaxie

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class AlertPollWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {

    override fun doWork(): Result {
        val ctx = applicationContext
        val appKey = AppPrefs.getAppKey(ctx)
        if (appKey.isBlank()) {
            return Result.success()
        }

        val sinceTs = AppPrefs.getLastSeenTs(ctx)
        val res = AlertClient.pollAlerts(appKey, sinceTs)
        val nowStr = SimpleDateFormat("dd/MM HH:mm", Locale("pt", "BR")).format(Date())

        if (!res.ok) {
            AppPrefs.setLastSync(ctx, "$nowStr (erro: ${res.error})")
            return if (res.error == "AUTH") Result.success() else Result.retry()
        }

        var maxTs = sinceTs
        for (alert in res.alerts) {
            if (alert.ts > maxTs) maxTs = alert.ts
            NotificationHelper.showAlert(
                context = ctx,
                idSeed = alert.id.hashCode(),
                title = alert.title,
                message = alert.message,
                highPriority = alert.priority == "high",
                kind = alert.kind,
                blockId = alert.blockId,
                openTab = alert.openTab
            )
        }

        if (maxTs > sinceTs) {
            AppPrefs.setLastSeenTs(ctx, maxTs)
        } else if (sinceTs == 0L) {
            AppPrefs.setLastSeenTs(ctx, System.currentTimeMillis())
        }

        val countLabel = if (res.alerts.isEmpty()) "sem novos alertas" else "${res.alerts.size} novo(s)"
        AppPrefs.setLastSync(ctx, "$nowStr · $countLabel")
        return Result.success()
    }
}
