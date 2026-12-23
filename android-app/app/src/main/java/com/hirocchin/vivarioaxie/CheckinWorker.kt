package com.hirocchin.vivarioaxie

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/** Envia a resposta da notificação. Sem internet, espera a conexão voltar em vez de perder a resposta. */
class CheckinWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val appKey = AppPrefs.getAppKey(applicationContext)
        val key = inputData.getString("key").orEmpty()
        val status = inputData.getString("status").orEmpty()
        if (appKey.isBlank() || key.isBlank()) return Result.failure()
        val res = AlertClient.submitQuickCheckin(appKey, key, status, inputData.getString("relacao").orEmpty())
        return when {
            res.ok -> Result.success()
            res.error == "AUTH" || runAttemptCount >= 12 -> {
                NotificationHelper.showDirectReplyConfirmation(
                    applicationContext,
                    key.hashCode(),
                    "Não consegui registrar sua resposta (${res.error ?: "erro"}). Me diga pelo chat."
                )
                Result.failure()
            }
            else -> Result.retry()
        }
    }

    companion object {
        fun enqueue(context: Context, key: String, status: String, relacao: String) {
            val request = OneTimeWorkRequestBuilder<CheckinWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setInputData(workDataOf("key" to key, "status" to status, "relacao" to relacao))
                .build()
            // A resposta mais nova da mesma atividade vale por cima da anterior
            WorkManager.getInstance(context).enqueueUniqueWork("checkin-$key", ExistingWorkPolicy.REPLACE, request)
        }
    }
}
