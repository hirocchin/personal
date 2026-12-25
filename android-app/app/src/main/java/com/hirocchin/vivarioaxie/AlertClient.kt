package com.hirocchin.vivarioaxie

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

data class VivarioAlert(
    val id: String,
    val ts: Long,
    val title: String,
    val message: String,
    val priority: String,
    val kind: String = "info",
    val blockId: String = "",
    val openTab: String = ""
)

data class PollResult(
    val ok: Boolean,
    val alerts: List<VivarioAlert> = emptyList(),
    val error: String? = null,
    val ends: List<BlockEnd>? = null
)

data class DirectCommandResult(
    val ok: Boolean,
    val reply: String = "",
    val error: String? = null,
    /** Nem chegou a conectar, então pode tentar de novo sem risco de duplicar. */
    val notSent: Boolean = false,
    val timedOut: Boolean = false
)

object AlertClient {
    private val mediaType = "text/plain; charset=utf-8".toMediaType()

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    /** A resposta do Jarvis passa pela IA e pode demorar mais que uma consulta comum. */
    private val replyClient: OkHttpClient by lazy { client.newBuilder().readTimeout(100, TimeUnit.SECONDS).build() }

    fun pollAlerts(appKey: String, sinceTs: Long): PollResult {
        val payload = JSONObject().apply {
            put("action", "vivarioPollAlerts")
            put("appKey", appKey)
            put("sinceTs", sinceTs)
        }
        return postJson(payload)
    }

    fun triggerTestAlert(appKey: String): PollResult {
        val payload = JSONObject().apply {
            put("action", "vivarioTestAlert")
            put("appKey", appKey)
        }
        return postJson(payload)
    }

    fun submitQuickCheckin(appKey: String, blockId: String, status: String, relacao: String): PollResult {
        val payload = JSONObject().apply {
            put("action", "vivarioQuickCheckin")
            put("appKey", appKey)
            put("blockId", blockId)
            put("status", status)
            if (relacao.isNotBlank()) put("relacao", relacao)
        }
        return postJson(payload)
    }

    fun sendDirectCommand(appKey: String, text: String, blockId: String = ""): DirectCommandResult {
        val payload = JSONObject().apply {
            put("action", "vivarioDirectCommand")
            put("appKey", appKey)
            put("text", text)
            if (blockId.isNotBlank()) put("blockId", blockId)
        }
        return try {
            val request = Request.Builder()
                .url(AppPrefs.DEFAULT_EXEC_URL)
                .post(payload.toString().toRequestBody(mediaType))
                .build()
            replyClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful || body.isBlank()) {
                    return DirectCommandResult(ok = false, error = "HTTP ${response.code}")
                }
                val json = JSONObject(body)
                if (!json.optBoolean("ok", false)) {
                    return DirectCommandResult(ok = false, error = json.optString("error", "Erro"))
                }
                DirectCommandResult(ok = true, reply = json.optString("reply", "Comando recebido pelo Jarvis!"))
            }
        } catch (e: UnknownHostException) {
            DirectCommandResult(ok = false, error = "sem conexão", notSent = true)
        } catch (e: ConnectException) {
            DirectCommandResult(ok = false, error = "sem conexão", notSent = true)
        } catch (e: SocketTimeoutException) {
            DirectCommandResult(ok = false, error = "demorou demais", timedOut = true)
        } catch (e: Exception) {
            DirectCommandResult(ok = false, error = e.message ?: "Falha de rede")
        }
    }

    fun createAppSession(appKey: String): String? {
        val payload = JSONObject().apply {
            put("action", "vivarioAppSession")
            put("appKey", appKey)
        }
        return try {
            val request = Request.Builder()
                .url(AppPrefs.DEFAULT_EXEC_URL)
                .post(payload.toString().toRequestBody(mediaType))
                .build()
            client.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful || body.isBlank()) return null
                val json = JSONObject(body)
                if (!json.optBoolean("ok", false)) return null
                json.optString("token", "").takeIf { it.length >= 32 }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun postJson(payload: JSONObject): PollResult {
        return try {
            val request = Request.Builder()
                .url(AppPrefs.DEFAULT_EXEC_URL)
                .post(payload.toString().toRequestBody(mediaType))
                .build()

            client.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful || body.isBlank()) {
                    return PollResult(ok = false, error = "HTTP ${response.code}")
                }
                val json = JSONObject(body)
                if (!json.optBoolean("ok", false)) {
                    val err = json.optString("error", "Erro desconhecido")
                    return PollResult(ok = false, error = err)
                }
                val list = mutableListOf<VivarioAlert>()
                val arr = json.optJSONArray("alerts")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        list.add(parseAlert(obj))
                    }
                }
                val single = json.optJSONObject("alert")
                if (single != null) {
                    list.add(parseAlert(single))
                }
                PollResult(ok = true, alerts = list, ends = BlockAlarms.parse(json.optJSONArray("fins")))
            }
        } catch (e: Exception) {
            PollResult(ok = false, error = e.message ?: "Falha de rede")
        }
    }

    private fun parseAlert(obj: JSONObject): VivarioAlert =
        VivarioAlert(
            id = obj.optString("id", System.currentTimeMillis().toString()),
            ts = obj.optLong("ts", System.currentTimeMillis()),
            title = obj.optString("title", "Vivário Axie"),
            message = obj.optString("message", ""),
            priority = obj.optString("priority", "default"),
            kind = obj.optString("kind", "info"),
            blockId = obj.optString("blockId", ""),
            openTab = obj.optString("openTab", "")
        )
}
