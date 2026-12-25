package com.hirocchin.vivarioaxie

import android.content.Context
import android.content.SharedPreferences

object AppPrefs {
    private const val PREFS_NAME = "vivario_axie_prefs"
    private const val KEY_APP_KEY = "app_key"
    private const val KEY_LAST_SEEN_TS = "last_seen_ts"
    private const val KEY_AUTO_OPEN = "auto_open"
    private const val KEY_LAST_SYNC = "last_sync"
    private const val KEY_SESSION_TOKEN = "dash_session_token"

    const val DEFAULT_EXEC_URL =
        "https://script.google.com/macros/s/AKfycbxx3n3OhSa_jC-3UkkU0P2tkfjbFSSrD7jxsh6VDhMBaTjTPBRY7WbQJMXNe4RXp79mUA/exec"
    const val VIVARIO_URL = "https://hirocchin.github.io/personal/vivario/"

    private fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getAppKey(context: Context): String =
        prefs(context).getString(KEY_APP_KEY, "")?.trim().orEmpty()

    fun setAppKey(context: Context, value: String) {
        prefs(context).edit().putString(KEY_APP_KEY, value.trim()).apply()
    }

    fun getSessionToken(context: Context): String =
        prefs(context).getString(KEY_SESSION_TOKEN, "")?.trim().orEmpty()

    fun setSessionToken(context: Context, token: String) {
        prefs(context).edit().putString(KEY_SESSION_TOKEN, token.trim()).apply()
    }

    fun getLastSeenTs(context: Context): Long =
        prefs(context).getLong(KEY_LAST_SEEN_TS, 0L)

    fun setLastSeenTs(context: Context, ts: Long) {
        prefs(context).edit().putLong(KEY_LAST_SEEN_TS, ts).apply()
    }

    fun isAutoOpen(context: Context): Boolean =
        prefs(context).getBoolean(KEY_AUTO_OPEN, true)

    fun setAutoOpen(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_AUTO_OPEN, enabled).apply()
    }

    /** Marca gravada na hora, para saber depois se o envio chegou a começar. */
    fun setReplySent(context: Context, id: String, sent: Boolean) {
        val e = prefs(context).edit()
        if (sent) e.putBoolean("reply_$id", true) else e.remove("reply_$id")
        e.commit()
    }

    fun isReplySent(context: Context, id: String): Boolean = prefs(context).getBoolean("reply_$id", false)

    fun getLastSync(context: Context): String =
        prefs(context).getString(KEY_LAST_SYNC, "ainda não executada").orEmpty()

    fun setLastSync(context: Context, text: String) {
        prefs(context).edit().putString(KEY_LAST_SYNC, text).apply()
    }
}
