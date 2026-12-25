package com.hirocchin.vivarioaxie

import android.content.Context
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

/** Envia ao Jarvis a mensagem escrita na notificação. Sem internet, espera a conexão voltar. */
class DirectReplyWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val ctx = applicationContext
        val text = inputData.getString("text").orEmpty()
        val notifId = inputData.getInt("notifId", NotificationHelper.QUICK_PROMPT_NOTIF_ID)
        val sendId = id.toString()
        if (text.isBlank()) return Result.failure()

        // Já tinha saído e o sistema reiniciou a tarefa: reenviar poderia registrar duas vezes ("+2h inteli")
        if (AppPrefs.isReplySent(ctx, sendId)) {
            AppPrefs.setReplySent(ctx, sendId, false)
            NotificationHelper.showReplyStatus(ctx, notifId, "Jarvis", unsure(text))
            return Result.failure()
        }
        AppPrefs.setReplySent(ctx, sendId, true)
        val res = AlertClient.sendDirectCommand(AppPrefs.getAppKey(ctx), text, inputData.getString("blockId").orEmpty())
        AppPrefs.setReplySent(ctx, sendId, false)

        if (!res.ok && res.notSent && runAttemptCount < 8) return Result.retry()
        when {
            res.ok -> NotificationHelper.showDirectReplyConfirmation(ctx, notifId, res.reply)
            res.error == "AUTH" ->
                NotificationHelper.showReplyStatus(ctx, notifId, "Jarvis", "A chave do app foi recusada. Abra o app e cole a chave de novo. Você escreveu: \"$text\"")
            res.timedOut -> NotificationHelper.showReplyStatus(ctx, notifId, "Jarvis", unsure(text))
            else ->
                NotificationHelper.showReplyStatus(ctx, notifId, "Jarvis", "Não foi possível enviar (${res.error ?: "erro"}). Você escreveu: \"$text\"")
        }
        return if (res.ok) Result.success() else Result.failure()
    }

    private fun unsure(text: String) = "Enviei, mas a resposta não voltou. Confira no chat se foi registrado: \"$text\""

    companion object {
        fun enqueue(context: Context, text: String, notifId: Int, blockId: String) {
            val request = OneTimeWorkRequestBuilder<DirectReplyWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .setInputData(workDataOf("text" to text, "notifId" to notifId, "blockId" to blockId))
            // Começa na hora. Antes do Android 12 isso exigiria um serviço em primeiro plano, e lá a tarefa comum já é rápida
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                request.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            }
            WorkManager.getInstance(context).enqueue(request.build())
        }
    }
}
