package com.bonitaa.crm

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

class ApiException(val code: Int, message: String) : Exception(message)

/** Small JSON client for the CRM's /api, signed in with the token from the web page. */
object Api {
    fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    fun get(ctx: Context, path: String): JSONObject = request(ctx, "GET", path, null, null)

    fun post(ctx: Context, path: String, body: JSONObject): JSONObject =
        request(ctx, "POST", path, "application/json", body.toString().toByteArray(Charsets.UTF_8))

    fun postBytes(ctx: Context, path: String, bytes: ByteArray, mime: String): JSONObject =
        request(ctx, "POST", path, mime, bytes)

    private fun request(ctx: Context, method: String, path: String, type: String?, body: ByteArray?): JSONObject {
        val base = Prefs.server(ctx) ?: throw ApiException(0, "The CRM address is not set")
        val token = Prefs.token(ctx) ?: throw ApiException(401, "Not signed in")
        val conn = URL(base.trimEnd('/') + "/api" + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 15_000
            conn.readTimeout = if (body != null && body.size > 100_000) 180_000 else 60_000
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Accept", "application/json")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", type ?: "application/octet-stream")
                conn.setFixedLengthStreamingMode(body.size)
                conn.outputStream.use { it.write(body) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401) Prefs.setToken(ctx, null) // signed out or expired: wait for the next web login
            if (code !in 200..299) throw ApiException(code, text.take(300))
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }
}
