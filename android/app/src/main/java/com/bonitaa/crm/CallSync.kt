package com.bonitaa.crm

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.CallLog
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/**
 * Call monitoring: reads the phone's own call log and sends the CRM only the calls to numbers on this
 * executive's watchlist (their leads, and leads they tapped "Call" on). Personal calls never leave the phone.
 * Calls are re-read with a 12-hour overlap (a call is logged when it ends, with its start time);
 * the CRM ignores calls it already has.
 */
object CallSync {
    private val lock = Any()
    private val executor = Executors.newSingleThreadExecutor()

    fun permitted(ctx: Context) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

    /** Returns how many calls the CRM stored, or -1 when not signed in. */
    fun run(ctx: Context): Int = synchronized(lock) {
        if (Prefs.token(ctx) == null || Prefs.server(ctx) == null) return -1
        val version = BuildConfig.VERSION_NAME
        if (!permitted(ctx)) {
            Api.post(ctx, "/phone/sync", JSONObject().put("calls", JSONArray()).put("permission", false).put("app_version", version))
            return 0
        }
        val watch = Api.get(ctx, "/phone/watchlist").getJSONArray("phones").let { a -> (0 until a.length()).map { a.getString(it) }.toSet() }
        val last = Prefs.lastCallMs(ctx, System.currentTimeMillis() - 2 * 86_400_000L)
        val from = last - 12 * 3_600_000L
        var newest = last
        val calls = JSONArray()
        ctx.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DATE, CallLog.Calls.DURATION),
            "${CallLog.Calls.DATE} > ?", arrayOf(from.toString()), "${CallLog.Calls.DATE} ASC",
        )?.use { c ->
            while (c.moveToNext()) {
                val number = c.getString(1)?.filter { it.isDigit() }?.takeLast(10) ?: continue
                if (number.length != 10 || number !in watch) continue
                val type = when (c.getInt(2)) {
                    CallLog.Calls.OUTGOING_TYPE -> "out"
                    CallLog.Calls.INCOMING_TYPE -> "in"
                    CallLog.Calls.MISSED_TYPE, CallLog.Calls.VOICEMAIL_TYPE -> "missed"
                    CallLog.Calls.REJECTED_TYPE, CallLog.Calls.BLOCKED_TYPE -> "rejected"
                    else -> continue
                }
                val date = c.getLong(3)
                newest = maxOf(newest, date)
                calls.put(
                    JSONObject().put("id", c.getLong(0).toString()).put("phone", number).put("type", type)
                        .put("at", Instant.ofEpochMilli(date).toString()).put("duration", c.getLong(4))
                )
            }
        }
        val r = Api.post(ctx, "/phone/sync", JSONObject().put("calls", calls).put("permission", true).put("app_version", version))
        Prefs.setLastCallMs(ctx, maxOf(newest, System.currentTimeMillis() - 12 * 3_600_000L))
        // Then send the phone recorder's recording of each connected lead call the CRM still needs.
        try {
            CallRecordings.upload(ctx, r.optJSONArray("need_audio"))
        } catch (_: Exception) {
        }
        r.optInt("added")
    }

    /** Sync now on a background thread (after a call, when the app comes back). */
    fun runAsync(ctx: Context) {
        val app = ctx.applicationContext
        executor.execute {
            try {
                run(app)
            } catch (_: Exception) {
            }
        }
    }

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Background sync every 15 minutes while there is internet. */
    fun schedule(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<CallSyncWorker>(15, TimeUnit.MINUTES).setConstraints(online).build()
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("bonitaa-call-sync", ExistingPeriodicWorkPolicy.KEEP, req)
    }

    /** One more sync a little later: the call recorder finishes saving the file after the call ends. */
    fun scheduleSoon(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<CallSyncWorker>().setInitialDelay(75, TimeUnit.SECONDS).setConstraints(online).build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("bonitaa-call-sync-soon", ExistingWorkPolicy.REPLACE, req)
    }
}

/**
 * Call reports: Android does not let apps record calls, so the recording comes from the phone's own dialer
 * (automatic call recording on Samsung, Xiaomi/Redmi, Oppo, Realme, Vivo, OnePlus, Honor). After a lead call the
 * app finds that recording among the phone's audio files, matched by the number in the file name or by time and
 * length, and uploads it. Only recordings of calls the CRM asks for (connected calls to this executive's leads)
 * are ever read or sent.
 */
object CallRecordings {
    val PERMISSION: String =
        if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE

    fun permitted(ctx: Context) = ContextCompat.checkSelfPermission(ctx, PERMISSION) == PackageManager.PERMISSION_GRANTED

    private const val MAX_BYTES = 40L * 1024 * 1024
    // Recorder folders and names: Samsung "Recordings/Call", Xiaomi "MIUI/sound_recorder/call_rec", OnePlus/Oppo/Realme
    // "Recordings/Call Recordings", Vivo "Record/Call", Honor "Sounds/CallRecord". A plain voice-memo folder does not count.
    private val CALL_HINT = Regex("call", RegexOption.IGNORE_CASE)

    private data class Audio(val id: Long, val name: String, val folder: String, val timeMs: Long, val durationMs: Long, val size: Long, val mime: String)

    private fun listAudio(ctx: Context, sinceMs: Long): List<Audio> {
        @Suppress("DEPRECATION")
        val folderCol = if (Build.VERSION.SDK_INT >= 29) MediaStore.Audio.Media.RELATIVE_PATH else MediaStore.Audio.Media.DATA
        val out = mutableListOf<Audio>()
        ctx.contentResolver.query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
            arrayOf(
                MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME, folderCol, MediaStore.Audio.Media.DATE_MODIFIED,
                MediaStore.Audio.Media.DATE_ADDED, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.MIME_TYPE,
            ),
            "${MediaStore.Audio.Media.DATE_MODIFIED} >= ? OR ${MediaStore.Audio.Media.DATE_ADDED} >= ?",
            arrayOf((sinceMs / 1000).toString(), (sinceMs / 1000).toString()), null,
        )?.use { c ->
            while (c.moveToNext()) {
                val modified = c.getLong(3) * 1000
                val added = c.getLong(4) * 1000
                out += Audio(
                    c.getLong(0), c.getString(1).orEmpty(), c.getString(2).orEmpty(), if (modified > 0) modified else added,
                    c.getLong(5), c.getLong(6), c.getString(7).orEmpty(),
                )
            }
        }
        return out
    }

    /** Higher = better match; null = this file is not the recording of that call. */
    private fun score(f: Audio, phone: String, start: Long, end: Long, durSec: Long): Int? {
        val numberMatch = f.name.filter { it.isDigit() }.contains(phone)
        val callFolder = CALL_HINT.containsMatchIn(f.folder) || CALL_HINT.containsMatchIn(f.name)
        if (!numberMatch && !callFolder) return null
        if (f.size <= 1000 || f.size > MAX_BYTES) return null
        // The recorder finishes writing the file as the call ends.
        if (f.timeMs < start - 60_000 || f.timeMs > end + 5 * 60_000) return null
        var s = (if (numberMatch) 50 else 0) + (if (callFolder) 20 else 0)
        if (f.durationMs > 0) {
            val diff = f.durationMs / 1000 - durSec
            // It may include the ringing (a bit longer) but cannot be much shorter than the connected call.
            if (diff < -maxOf(10L, durSec / 5) || diff > 120) return null
            s += 30 - minOf(30L, abs(diff)).toInt()
        } else if (!numberMatch) return null
        return s + 20 - minOf(20L, abs(f.timeMs - end) / 15_000).toInt()
    }

    /** [need] = calls the CRM wants a recording for: [{id, phone, at, duration}]. Returns how many were uploaded. */
    fun upload(ctx: Context, need: JSONArray?): Int {
        if (need == null || need.length() == 0 || !permitted(ctx)) return 0
        val wanted = (0 until need.length()).map { need.getJSONObject(it) }
        val earliest = wanted.minOf { Instant.parse(it.getString("at")).toEpochMilli() }
        val files = listAudio(ctx, earliest - 120_000)
        val used = mutableSetOf<Long>()
        val missing = JSONArray()
        var sent = 0
        for (w in wanted) {
            val start = Instant.parse(w.getString("at")).toEpochMilli()
            val dur = w.optLong("duration")
            val end = start + dur * 1000
            if (System.currentTimeMillis() - end < 60_000) continue // the recorder may still be saving it
            val best = files.filter { it.id !in used }
                .mapNotNull { f -> score(f, w.getString("phone"), start, end, dur)?.let { f to it } }
                .maxByOrNull { it.second }?.first
            if (best == null) {
                missing.put(w.getInt("id"))
                continue
            }
            try {
                val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, best.id)
                val bytes = ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: continue
                Api.postBytes(
                    ctx,
                    "/phone/recording?call=" + Api.enc(w.getString("id")) + "&name=" + Api.enc(best.name),
                    bytes,
                    best.mime.ifEmpty { "audio/mp4" },
                )
                used += best.id
                sent++
            } catch (_: Exception) {
            }
        }
        if (missing.length() > 0) {
            try {
                val recorder = files.any { CALL_HINT.containsMatchIn(it.folder) }
                Api.post(ctx, "/phone/recording-missing", JSONObject().put("ids", missing).put("recorder_found", recorder))
            } catch (_: Exception) {
            }
        }
        return sent
    }
}

class CallSyncWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result = try {
        CallSync.run(applicationContext)
        Result.success()
    } catch (e: ApiException) {
        if (e.code == 401 || e.code == 0) Result.success() else Result.retry()
    } catch (_: Exception) {
        Result.retry()
    }
}
