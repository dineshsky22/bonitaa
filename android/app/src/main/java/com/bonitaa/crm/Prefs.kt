package com.bonitaa.crm

import android.content.Context
import android.content.SharedPreferences

/** The CRM address and the login token the web page hands over, for background call sync. */
object Prefs {
    private fun sp(ctx: Context): SharedPreferences = ctx.getSharedPreferences("bonitaa", Context.MODE_PRIVATE)

    fun server(ctx: Context): String? = sp(ctx).getString("server", null)?.takeIf { it.isNotBlank() }
    fun setServer(ctx: Context, url: String) = sp(ctx).edit().putString("server", url).apply()

    fun token(ctx: Context): String? = sp(ctx).getString("token", null)?.takeIf { it.isNotBlank() }
    fun setToken(ctx: Context, token: String?) = sp(ctx).edit().putString("token", token).apply()

    fun lastCallMs(ctx: Context, default: Long): Long = sp(ctx).getLong("calls_last_ms", default)
    fun setLastCallMs(ctx: Context, ms: Long) = sp(ctx).edit().putLong("calls_last_ms", ms).apply()
}
