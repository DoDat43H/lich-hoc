package vn.lichhoc.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class ScheduleWidget extends AppWidgetProvider {
    private static final String TAG = "LichHocWidget";
    private static final String MIUI_UPDATE = "miui.appwidget.action.APPWIDGET_UPDATE";
    private static final String ACTION_FLIP = "vn.lichhoc.widget.FLIP";
    private static final String EXTRA_ID = "widget-id";
    private static final String EXTRA_PAGE = "target-page";
    private static final String EXTRA_DIR = "flip-dir";
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static final Map<Integer, List<Runnable>> PENDING_SETTLE = new HashMap<>();

    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_FLIP.equals(intent.getAction())) {
            int id = intent.getIntExtra(EXTRA_ID, -1);
            try {
                if (id >= 0) {
                    if (intent.hasExtra(EXTRA_PAGE)) {
                        int target = intent.getIntExtra(EXTRA_PAGE, 0) == 1 ? 1 : 0;
                        showPage(context, id, target);
                    } else {
                        // Tương thích PendingIntent cũ trước khi launcher làm mới nút bấm.
                        int current = WidgetStore.page(context, id, WidgetStore.dayMode(context));
                        showPage(context, id, 1 - current);
                    }
                }
            } catch (Exception failure) {
                Log.w(TAG, "Không đổi được trang widget", failure);
            }
            return;
        }
        if (intent != null && MIUI_UPDATE.equals(intent.getAction())) {
            try {
                renderAll(context, true);
                RefreshJob.ensurePeriodic(context);
                fetchInBroadcast(context, false);
            } catch (Exception failure) {
                Log.w(TAG, "Lỗi cập nhật widget theo broadcast MIUI", failure);
            }
            return;
        }
        super.onReceive(context, intent);
    }

    private static void showPage(Context context, int id, int page) {
        WidgetStore.savePage(context, id, page);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        // Nút ‹/› lật trang trực tiếp trên StackView hiện có (mượt, không dựng lại layout); chỉ chốt trang 1 lần sau 800ms.
        update(context, manager, id, page, false);
        scheduleSettle(context, id, page, false);
    }

    // API 26–30 dùng RemoteViewsService (kết nối adapter bất đồng bộ khi widget vừa tạo mới):
    // gửi lại đúng trang đích một lần sau khi adapter đã gắn để không bị về trang 0 do đợi kết nối.
    private static void scheduleSettle(Context context, int id, int page, boolean multiShot) {
        // Khi adapter mới kết nối bất đồng bộ trên Android 8–11, các lệnh setDisplayedChild gửi khi
        // mAdapter còn null bị StackView bỏ qua. Chốt lại ở 3 mốc thởi gian để kể cả khi MIUI bận làm
        // service bind chậm, lệnh chốt cuối cùng vẫn rơi vào lúc adapter đã gắn xong. Mỗi lệnh là
        // setDisplayedChild idempotent, và chỉ giữ batch mới nhất cho mỗi widgetId.
        final Context app = context.getApplicationContext();
        long[] delays = multiShot ? new long[]{800L, 1800L, 3200L} : new long[]{800L};
        synchronized (PENDING_SETTLE) {
            List<Runnable> old = PENDING_SETTLE.remove(id);
            if (old != null) for (Runnable r : old) UI.removeCallbacks(r);
            final List<Runnable> batch = new ArrayList<>();
            PENDING_SETTLE.put(id, batch);
            for (long delay : delays) {
                Runnable task = new Runnable() {
                    @Override public void run() {
                        synchronized (PENDING_SETTLE) {
                            List<Runnable> cur = PENDING_SETTLE.get(id);
                            if (cur != batch) return;
                            cur.remove(this);
                            if (cur.isEmpty()) PENDING_SETTLE.remove(id);
                        }
                        try {
                            AppWidgetManager manager = AppWidgetManager.getInstance(app);
                            for (int existing : manager.getAppWidgetIds(new ComponentName(app, ScheduleWidget.class))) {
                                if (existing == id) {
                                    update(app, manager, id, page, false);
                                    return;
                                }
                            }
                        } catch (Exception failure) {
                            Log.w(TAG, "Không chốt được trang widget sau khi gắn adapter", failure);
                        }
                    }
                };
                batch.add(task);
                UI.postDelayed(task, delay);
            }
        }
    }

    private static PendingIntent flipIntent(Context context, int id, int page) {
        Intent intent = new Intent(context, ScheduleWidget.class).setAction(ACTION_FLIP)
            .putExtra(EXTRA_ID, id).putExtra(EXTRA_PAGE, page == 1 ? 1 : 0);
        int requestCode = id * 100 + (page == 1 ? 22 : 21);
        return PendingIntent.getBroadcast(context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Intent stackServiceIntent(Context context, int id) {
        return new Intent(context, ScheduleStackService.class)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            .setData(Uri.parse("lichhoc://stack/" + id + "?s=" + WidgetStore.stackSession(context, id)));
    }

    private static PendingIntent stackTemplateIntent(Context context, int id) {
        // Để data trống trong template và truyền URL ngày cụ thể qua FillInIntent:
        // fillIn của data luôn được hệ thống nhận khi template chưa gán data.
        // Template phải mutable trên Android 12+ để PendingIntent nhận FillInIntent.
        Intent template = new Intent(Intent.ACTION_VIEW);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getActivity(context, id * 100 + 10, template, flags);
    }

    static int maxRows(int heightDp) {
        // StackView cao = heightDp - 45 (sau tiêu đề 28dp, padding và margin) và đo thẻ con bằng 0.9 * stackHeight (AT_MOST).
        // Dự phòng thêm 10dp cho padding riêng của AppWidgetHostView trên từng launcher.
        // Chiều cao phần đầu thẻ cố định trong XML: padding 3+2=5 + hàng tiêu đề 20 + stack_info (14 + margin 1+1) = 41dp.
        // Mỗi hàng lịch widget_row cao 21dp + margin dưới 2dp = 23dp; không dùng footer nên ngân sách không phụ thuộc cỡ chữ.
        int cardBudget = Math.round(0.9f * Math.max(0, heightDp - 45)) - 10;
        int rows = (int) Math.floor((cardBudget - 41) / 23d);
        return Math.max(1, Math.min(7, rows));
    }

    static RemoteViews buildCard(Context context, ScheduleData.Pair pair, WidgetStore.Feed feed,
                                 LocalDate date, boolean isTomorrow, int max, int widthDp, int heightDp) {
        RemoteViews card = new RemoteViews(context.getPackageName(), R.layout.widget_stack_page);
        float density = context.getResources().getDisplayMetrics().density;
        // StackView đo thẻ bằng AT_MOST: đặt minHeight (setMinimumHeight có @RemotableViewMethod mọi API)
        // cùng minWidth trong XML để thẻ luôn giữ tỉ lệ chồng thẻ mặc định 10% của StackView, không co theo chữ.
        int minHeightPx = Math.round(Math.max(52, Math.round(0.9f * (heightDp - 45))) * density);
        card.setInt(R.id.stack_page_root, "setMinimumHeight", minHeightPx);
        org.json.JSONObject data = feed == null ? null : feed.data;
        boolean fromDisk = feed == null || feed.fromDisk;
        ScheduleData.Day day = ScheduleData.day(data, pair, date);
        card.setTextViewText(R.id.stack_heading, isTomorrow ? "Lịch ngày mai" : "Lịch hôm nay");
        card.setTextViewText(R.id.stack_date, ScheduleData.label(date));
        String status = day.status(pair, fromDisk);

        card.removeAllViews(R.id.stack_rows);
        // Thông tin phụ và số tiết còn lại (+N mục) đặt gọn trong stack_info có chiều cao cố định.
        // Nhờ đó dù widget nhỏ cỡ nào cũng không cắt đáy thẻ và không bao giờ ẩn âm thầm các tiết còn lại.
        card.setTextViewText(R.id.stack_footer, "");
        card.setViewVisibility(R.id.stack_footer, View.GONE);

        if (day.lines.isEmpty()) {
            String emptyText = day.empty(pair);
            if (isTomorrow && emptyText != null) emptyText = emptyText.replace("hôm nay", "ngày mai");
            card.setTextViewText(R.id.stack_info, emptyText);
            card.setContentDescription(R.id.stack_info, (pair == null ? "Chưa chọn lớp" : pair.code()) + ". "
                + (isTomorrow ? "Ngày mai" : "Hôm nay") + ". " + emptyText);
        } else {
            List<ScheduleData.Line> shown = new ArrayList<>(day.lines.subList(0, Math.min(max, day.lines.size())));
            if (pair != null && pair.hasGrade() && shown.size() >= 2
                    && shown.stream().allMatch(row -> row.grade == shown.get(0).grade)) {
                day.lines.stream().filter(row -> row.grade != shown.get(0).grade).findFirst()
                    .ifPresent(row -> shown.set(shown.size() - 1, row));
            }
            for (ScheduleData.Line line : shown) {
                RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
                row.setTextViewText(R.id.row_class, line.classCode);
                row.setTextColor(R.id.row_class, Color.parseColor(line.grade ? "#22576D" : "#245538"));
                row.setInt(R.id.row_root, "setBackgroundResource", line.grade ? R.drawable.row_grade : R.drawable.row_k43);
                row.setTextViewText(R.id.row_subject, line.title);
                row.setTextViewText(R.id.row_period, line.period());
                card.addView(R.id.stack_rows, row);
            }
            int remaining = day.lines.size() - shown.size();
            String infoText = remaining > 0
                ? "+" + remaining + " mục" + (pair == null ? "" : " · " + pair.title())
                : (pair == null ? status : pair.title() + " · " + status);
            card.setTextViewText(R.id.stack_info, infoText);
            card.setContentDescription(R.id.stack_info, (pair == null ? "Chưa chọn lớp" : pair.code()) + ". "
                + (isTomorrow ? "Ngày mai" : "Hôm nay") + ". "
                + (remaining > 0 ? "Hiện " + shown.size() + " của " + day.lines.size() + " tiết. Chạm để xem đủ. " : "") + status);
        }

        Intent fillIn = new Intent();
        String url = pair == null
            ? "lichhoc-widget://setup"
            : ScheduleData.SITE + "#widget=" + pair.code() + (isTomorrow ? "&day=tomorrow" : "");
        fillIn.setData(Uri.parse(url));
        card.setOnClickFillInIntent(R.id.stack_page_root, fillIn);
        return card;
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            try { update(context, manager, id, null, true); }
            catch (Exception failure) { Log.w(TAG, "Lỗi dựng RemoteViews cho widget " + id, failure); }
        }
        try { RefreshJob.ensurePeriodic(context); } catch (Exception ignored) { }
        try { fetchInBroadcast(context, false); } catch (Exception ignored) { }
    }

    @Override public void onEnabled(Context context) {
        super.onEnabled(context);
        try { RefreshJob.ensurePeriodic(context); } catch (Exception ignored) { }
    }


    private void fetchInBroadcast(Context context, boolean manual) {
        if (WidgetStore.pair(context) == null) return;
        Future<?> work = WidgetStore.refresh(context, manual);
        if (work == null) {
            try { RefreshJob.request(context, manual); } catch (Exception ignored) { }
            return;
        }
        final PendingResult pending = goAsync();
        if (pending == null) return;
        new Thread(() -> {
            try { work.get(8, TimeUnit.SECONDS); }
            catch (Exception ignored) { }
            finally {
                try { pending.finish(); } catch (Exception ignored) { }
            }
        }, "widget-update-fetch").start();
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        try { update(context, manager, id, null); }
        catch (Exception failure) { Log.w(TAG, "Lỗi cập nhật kích thước widget " + id, failure); }
    }

    @Override public void onDisabled(Context context) {
        try { RefreshJob.cancel(context); } catch (Exception ignored) { }
        try { RefreshReceiver.cancelMidnightAlarm(context); } catch (Exception ignored) { }
    }

    @Override public void onDeleted(Context context, int[] ids) {
        for (int id : ids) {
            try { WidgetStore.forgetPage(context, id); } catch (Exception ignored) { }
        }
    }

    private static int[] all(Context context, AppWidgetManager manager) {
        return manager.getAppWidgetIds(new ComponentName(context, ScheduleWidget.class));
    }

    static boolean hasWidgets(Context context) {
        return all(context, AppWidgetManager.getInstance(context)).length > 0;
    }

    static void renderAll(Context context) {
        renderAll(context, false);
    }

    // forceReconnect = true (Làm mới, Lưu lớp, MIUI update, nút đổi trang): trên Android 8–11 tạo phiên
    // kết nối adapter mới để phục hồi chắc chắn nếu StackView bị mất mAdapter hoặc kết nối bị ngắt lúc cài đè.
    // forceReconnect = false (cập nhật nền định kỳ / sau khi tải feed): giữ nguyên phiên đang chạy và dùng
    // notifyAppWidgetViewDataChanged để nạp dữ liệu mới tại chỗ, không mất trang user đang xem.
    static void renderAll(Context context, boolean forceReconnect) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) {
            // targetPage = null: cập nhật nội dung thẻ nhưng giữ nguyên trang user đang vuốt xem.
            try { update(context, manager, id, null, forceReconnect); }
            catch (Exception failure) { Log.w(TAG, "Lỗi render widget " + id, failure); }
        }
    }

    static void setInitialPage(Context context, String mode) {
        int page = "tomorrow".equals(mode) ? 1 : 0;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) {
            WidgetStore.savePage(context, id, page);
            try { update(context, manager, id, page, true); }
            catch (Exception failure) { Log.w(TAG, "Lỗi đặt trang ban đầu cho widget " + id, failure); }
        }
        if (all(context, manager).length == 0) renderAll(context, true);
    }

    private static void update(Context context, AppWidgetManager manager, int id, Integer targetPage) {
        update(context, manager, id, targetPage, false);
    }

    private static void update(Context context, AppWidgetManager manager, int id, Integer targetPage, boolean rotateSession) {
        // Áp dụng cứu hộ phiên mới trên MỌI phiên bản Android (kể cả Android 12+ / MIUI / HyperOS):
        // launcher không giữ StackView cũ khi layoutId đổi, FilterComparison không chặn Intent mới.
        boolean freshSession = rotateSession;
        if (freshSession) {
            WidgetStore.rotateStackSession(context, id);
            if (targetPage == null) targetPage = WidgetStore.page(context, id, WidgetStore.dayMode(context));
        }
        manager.updateAppWidget(id, buildWidget(context, manager, id, targetPage));
        try { manager.notifyAppWidgetViewDataChanged(id, R.id.widget_stack); } catch (Exception ignored) { }
        // Kết nối RemoteViewsService là bất đồng bộ trên mọi SDK và setAdapter đặt lại mWhichChild=0:
        // chốt lại đúng trang đích sau khi adapter kết nối xong (rotateSession=false để không xoay lặp).
        if (freshSession && targetPage != null) scheduleSettle(context, id, targetPage, true);
    }

    static int outerLayouts(int index) {
        int[] ids = {R.layout.zz_schedule_stack_page_v3, R.layout.zz_schedule_stack_page_v3b,
                     R.layout.zz_schedule_stack_page_v3c, R.layout.zz_schedule_stack_page_v3d};
        return ids[((index % 4) + 4) % 4];
    }

    static RemoteViews buildWidget(Context context, AppWidgetManager manager, int id, Integer targetPage) {
        ScheduleData.Pair pair = WidgetStore.pair(context);
        WidgetStore.Feed feed = WidgetStore.read(context);
        LocalDate today = ScheduleData.dayVN(Instant.now());
        Bundle size = manager.getAppWidgetOptions(id);
        int height = size == null ? 180 : size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180);
        int width = size == null ? 250 : size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
        if (height <= 0) height = 180;
        if (width <= 0) width = 250;
        int max = maxRows(height);

        RemoteViews todayCard = buildCard(context, pair, feed, today, false, max, width, height);
        RemoteViews tomorrowCard = buildCard(context, pair, feed, today.plusDays(1), true, max, width, height);

        // Mỗi khi xoay phiên kết nối adapter (freshSession) trên mọi SDK, chẵn/lẻ phiên chọn 1 trong 2
        // file layout sinh đôi giống hệt nhau. Vì layoutId đổi, AppWidgetHostView bắt buộc gọi apply()
        // inflate một StackView MỚI TINH thay vì reapply lên StackView đang kẹt (mAdapter/mViewsMap lỗi).
        // Khi phiên không đổi (refresh nền thông thường), layoutId giữ nguyên nên vẫn reapply mượt tại chỗ.
        // Dùng 4 layout vỏ sinh đôi giống hệt nhau (ID resource khác nhau) và quay vòng theo phiên mỗi lần
        // cứu hộ tiến đúng 1 bước. Nếu chỉ có 2 layout, khi 2 lần cứu hộ xảy ra sát nhau trước khi launcher kịp
        // áp bản đầu (hoặc launcher huỷ inflate bất đồng bộ đang chạy), parity chẵn/lẻ sẽ quay lại đúng layoutId
        // cũ khiến launcher reapply lên StackView cũ. Với 4 layout, phải bỏ sót tới 3 bản cập nhật liên tiếp mới trùng.
        int outerLayout = outerLayouts((int) ((WidgetStore.stackSession(context, id) - 1L) & 3L));
        RemoteViews widget = new RemoteViews(context.getPackageName(), outerLayout);
        widget.setTextViewText(R.id.widget_dots, "⇅ Kéo để đổi trang");
        // Dùng thống nhất RemoteViewsService (ScheduleStackService) trên mọi Android 8–16.
        // Trên Android 12+ tuyệt đối không dùng RemoteCollectionItems: lớp đó tạo AdapterChildHostView
        // bên trong tiến trình launcher và gọi trực tiếp StackView.setAdapter -> launcher MIUI/HyperOS
        // không dựng được thẻ (ô widget chỉ hiện thanh nút phía trên). RemoteViewsService chạy Factory
        // trong tiến trình app Lịch học, MIUI/HyperOS bind và hiển thị đầy đủ.
        widget.setRemoteAdapter(R.id.widget_stack, stackServiceIntent(context, id));
        widget.setPendingIntentTemplate(R.id.widget_stack, stackTemplateIntent(context, id));
        if (targetPage != null) {
            widget.setDisplayedChild(R.id.widget_stack, targetPage == 1 ? 1 : 0);
        }

        widget.setOnClickPendingIntent(R.id.widget_prev, flipIntent(context, id, 0));
        widget.setOnClickPendingIntent(R.id.widget_next, flipIntent(context, id, 1));
        widget.setOnClickPendingIntent(R.id.widget_refresh, RefreshReceiver.refreshIntent(context));

        return widget;
    }
}
