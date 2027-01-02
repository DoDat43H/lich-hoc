package vn.lichhoc.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import android.util.Log;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

final class WidgetStore {
    private static final String PREF = "widget-classes";
    private static final String CACHE = "widget-feed-v1.json";
    private static final int MAX_BYTES = 600000;
    private static final ExecutorService FETCH = Executors.newSingleThreadExecutor();
    private static Future<?> pending;
    private static volatile long lastSuccess;
    private static volatile Feed current;
    static final class Feed {
        final JSONObject data;
        final boolean fromDisk;
        Feed(JSONObject data, boolean fromDisk) { this.data=data; this.fromDisk=fromDisk; }
    }
    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREF,Context.MODE_PRIVATE); }
    static ScheduleData.Pair pair(Context context) { return ScheduleData.parsePair(prefs(context).getString("pair", "")); }
    static boolean savePair(Context context,ScheduleData.Pair pair) { return prefs(context).edit().putString("pair",pair.code()).commit(); }
    static String dayMode(Context context) { return "tomorrow".equals(prefs(context).getString("dayMode", "today")) ? "tomorrow" : "today"; }
    static boolean saveDayMode(Context context, String mode) { return prefs(context).edit().putString("dayMode", "tomorrow".equals(mode) ? "tomorrow" : "today").commit(); }
    static int page(Context context, int widgetId, String defaultMode) {
        int saved = prefs(context).getInt("page-" + widgetId, -1);
        if (saved == 0 || saved == 1) return saved;
        return "tomorrow".equals(defaultMode) ? 1 : 0;
    }
    static void savePage(Context context, int widgetId, int page) { prefs(context).edit().putInt("page-" + widgetId, page == 1 ? 1 : 0).apply(); }
    static void forgetPage(Context context, int widgetId) { prefs(context).edit().remove("page-" + widgetId).apply(); }

    // Phiên kết nối adapter trên Android 8–11: nằm trong URI data của service intent để
    // AdapterViewAnimator.setRemoteViewsAdapter nhận ra thay đổi qua Intent.FilterComparison
    // (FilterComparison bỏ qua extras nên đặt version trong extra không có tác dụng).
    static long stackSession(Context context, int widgetId) {
        return prefs(context).getLong("stack-session-" + widgetId, 1L);
    }
    static synchronized long rotateStackSession(Context context, int widgetId) {
        long next = prefs(context).getLong("stack-session-seq", 1L) + 1L;
        prefs(context).edit()
            .putLong("stack-session-seq", next)
            .putLong("stack-session-" + widgetId, next)
            .commit();
        return next;
    }
    private static AtomicFile file(Context context) { return new AtomicFile(new File(context.getFilesDir(), CACHE)); }
    static Feed read(Context context) {
        Feed known = current;
        if (known != null) return known;
        try {
            byte[] bytes = file(context).readFully();
            if (bytes.length > MAX_BYTES) return new Feed(null,true);
            return new Feed(ScheduleData.parseFeed(new String(bytes,StandardCharsets.UTF_8)),true);
        } catch (Exception unavailable) { return new Feed(null,true); }
    }
    // Chỉ tính khoảng chờ từ lần tải THÀNH CÔNG gần nhất. Nếu tải lỗi mạng thì cho thử lại ngay,
    // tránh chặn thao tác Lưu lớp hoặc bấm Làm mới của người dùng ngay sau một lần tải lỗi.
    static boolean isThrottled(boolean manual, long nowMs, long lastSuccessMs) {
        return lastSuccessMs > 0 && nowMs - lastSuccessMs < (manual ? 3000L : 45000L);
    }
    static synchronized Future<?> refresh(Context context, boolean manual) {
        if (pending != null && !pending.isDone()) return pending;
        Context app = context.getApplicationContext();
        long now = System.currentTimeMillis();
        if (isThrottled(manual, now, lastSuccess)) return null;
        pending = FETCH.submit(() -> {
            Feed before = read(app);
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection)new URL(ScheduleData.ENDPOINT + "?v=" + now/300000L).openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setConnectTimeout(3500);
                conn.setReadTimeout(3500);
                long deadline = android.os.SystemClock.elapsedRealtime() + 7500;
                if (conn.getResponseCode() != 200 || conn.getContentLength() > MAX_BYTES) throw new IllegalStateException("unavailable");
                byte[] bytes;
                try (InputStream stream=conn.getInputStream(); ByteArrayOutputStream buffer=new ByteArrayOutputStream()) {
                    byte[] chunk=new byte[4096];
                    int count;
                    while ((count=stream.read(chunk)) != -1) {
                        if (buffer.size()+count > MAX_BYTES || android.os.SystemClock.elapsedRealtime()>deadline) throw new IllegalStateException("response too large or too slow");
                        buffer.write(chunk,0,count);
                    }
                    bytes=buffer.toByteArray();
                }
                JSONObject data=ScheduleData.parseFeed(new String(bytes,StandardCharsets.UTF_8));
                lastSuccess=System.currentTimeMillis();
                if (before.data != null && Instant.parse(data.getString("checkedAt")).isBefore(Instant.parse(before.data.getString("checkedAt")))) {
                    current=new Feed(before.data,true);
                } else {
                    try {
                        AtomicFile path=file(app);
                        FileOutputStream out=path.startWrite();
                        try { out.write(bytes); path.finishWrite(out); }
                        catch (Exception failure) { path.failWrite(out); throw failure; }
                    } catch (Exception diskError) { Log.w("LichHocWidget", "Cannot cache timetable"); }
                    current=new Feed(data,false);
                }
            } catch (Exception noNetwork) { current=new Feed(before.data,true); }
            finally {
                if (conn!=null) conn.disconnect();
                ScheduleWidget.renderAll(app);
            }
        });
        return pending;
    }
}
