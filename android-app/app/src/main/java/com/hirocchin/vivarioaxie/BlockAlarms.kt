package com.hirocchin.vivarioaxie

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/** Fim de uma atividade da agenda. `key` é o identificador que o servidor usa no check-in. */
data class BlockEnd(val key: String, val title: String, val ts: Long, val minutes: Int)

/**
 * Agenda no próprio celular um alarme para o fim de cada atividade. Assim o aviso sai na hora,
 * mesmo sem internet, em vez de esperar a consulta ao servidor (15 minutos ou mais).
 */
object BlockAlarms {
    private const val PREFS = "vivario_block_alarms"
    private const val KEY_LIST = "ends"
    private const val KEY_DONE = "done"
    private const val KEEP_DONE_MS = 3L * 24 * 60 * 60 * 1000

    fun parse(arr: JSONArray?): List<BlockEnd>? {
        if (arr == null) return null
        val out = mutableListOf<BlockEnd>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val key = o.optString("key", "")
            val ts = o.optLong("ts", 0L)
            if (key.isNotBlank() && ts > 0L) out.add(BlockEnd(key, o.optString("title", "Atividade"), ts, o.optInt("min", 0)))
        }
        return out
    }

    /** Troca a lista inteira: o que saiu da agenda ou mudou de horário deixa de tocar no horário antigo. */
    @Synchronized
    fun sync(context: Context, ends: List<BlockEnd>) {
        val now = System.currentTimeMillis()
        val old = load(context)
        val next = ends.filter { !isHandled(context, it.key, it.ts) }.toMutableList()
        // Um fim que acabou de passar sai da lista do servidor antes de o alarme tocar: mantém por 10 minutos
        old.filter { o -> o.ts <= now && now - o.ts < 600_000L && next.none { it.key == o.key } }.forEach { next.add(it) }
        old.filter { o -> next.none { it.key == o.key } }.forEach { cancel(context, it.key) }
        save(context, next)
        next.filter { it.ts > now }.forEach { schedule(context, it) }
    }

    /** Depois de reiniciar o celular ou atualizar o app, o Android esquece os alarmes. */
    @Synchronized
    fun rescheduleAll(context: Context) {
        val now = System.currentTimeMillis()
        load(context).filter { it.ts > now }.forEach { schedule(context, it) }
    }

    fun find(context: Context, key: String): BlockEnd? = load(context).firstOrNull { it.key == key }

    /** Já avisou ou já foi respondido para este horário. Se a atividade mudar para mais tarde, avisa de novo. */
    fun isHandled(context: Context, key: String, ts: Long): Boolean {
        val done = JSONObject(prefs(context).getString(KEY_DONE, "{}") ?: "{}").optLong(key, 0L)
        return done > 0L && (ts <= 0L || ts <= done + 60_000L)
    }

    @Synchronized
    fun markHandled(context: Context, key: String, ts: Long) {
        val done = JSONObject(prefs(context).getString(KEY_DONE, "{}") ?: "{}")
        val now = System.currentTimeMillis()
        val old = done.keys().asSequence().filter { now - done.optLong(it, 0L) > KEEP_DONE_MS }.toList()
        old.forEach { done.remove(it) }
        done.put(key, maxOf(ts, done.optLong(key, 0L), if (ts <= 0L) now else 0L))
        prefs(context).edit().putString(KEY_DONE, done.toString()).apply()
    }

    private fun schedule(context: Context, end: BlockEnd) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = pending(context, end.key)
        val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        try {
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, end.ts, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, end.ts, pi)
            }
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, end.ts, pi)
        }
    }

    private fun cancel(context: Context, key: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(pending(context, key))
    }

    private fun pending(context: Context, key: String): PendingIntent {
        val intent = Intent(context, BlockEndReceiver::class.java).apply {
            action = BlockEndReceiver.ACTION_BLOCK_END
            putExtra(BlockEndReceiver.EXTRA_KEY, key)
        }
        return PendingIntent.getBroadcast(
            context,
            key.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun load(context: Context): List<BlockEnd> =
        parse(JSONArray(prefs(context).getString(KEY_LIST, "[]") ?: "[]")) ?: emptyList()

    private fun save(context: Context, list: List<BlockEnd>) {
        val arr = JSONArray()
        list.forEach { e ->
            arr.put(JSONObject().put("key", e.key).put("title", e.title).put("ts", e.ts).put("min", e.minutes))
        }
        prefs(context).edit().putString(KEY_LIST, arr.toString()).apply()
    }
}
