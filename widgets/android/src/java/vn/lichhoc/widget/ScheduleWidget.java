package vn.lichhoc.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class ScheduleWidget extends AppWidgetProvider {
    private static final String TAG = "LichHocWidget";
    private static final String MIUI_UPDATE = "miui.appwidget.action.APPWIDGET_UPDATE";
    private static final String ACTION_FLIP = "vn.lichhoc.widget.FLIP";
    private static final String EXTRA_ID = "widget-id";
    private static final String EXTRA_DIR = "flip-dir";

    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_FLIP.equals(intent.getAction())) {
            int id = intent.getIntExtra(EXTRA_ID, -1);
            int dir = intent.getIntExtra(EXTRA_DIR, 1);
            try {
                if (id >= 0) flip(context, id, dir);
            } catch (Exception failure) {
                Log.w(TAG, "Không lật được trang widget", failure);
            }
            return;
        }
        if (intent != null && MIUI_UPDATE.equals(intent.getAction())) {
            try {
                renderAll(context);
                RefreshJob.ensurePeriodic(context);
                fetchInBroadcast(context, false);
            } catch (Exception failure) {
                Log.w(TAG, "Lỗi cập nhật widget theo broadcast MIUI", failure);
            }
            return;
        }
        super.onReceive(context, intent);
    }

    private static void flip(Context context, int id, int dir) {
        int current = WidgetStore.page(context, id, WidgetStore.dayMode(context));
        int next = 1 - current; // 2 trang: ‹ và › đều đổi qua lại giữa Hôm nay và Ngày mai
        WidgetStore.savePage(context, id, next);
        // Luôn gửi full updateAppWidget (không partiallyUpdateAppWidget): launcher lưu lại đúng
        // trạng thái trang đang hiện, reapply/restore/reboot không bị lệch trạng thái.
        update(context, AppWidgetManager.getInstance(context), id);
    }

    private static void showPage(RemoteViews views, int page) {
        views.setViewVisibility(R.id.page_today, page == 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.page_tomorrow, page == 1 ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.widget_dots, page == 0 ? "● ○" : "○ ●");
        views.setContentDescription(R.id.widget_dots, page == 0 ? "Trang hôm nay, 1 trên 2" : "Trang ngày mai, 2 trên 2");
    }

    private static PendingIntent flipIntent(Context context, int id, int dir) {
        Intent intent = new Intent(context, ScheduleWidget.class).setAction(ACTION_FLIP)
            .putExtra(EXTRA_ID, id).putExtra(EXTRA_DIR, dir);
        int requestCode = id * 100 + (dir < 0 ? 1 : 2);
        return PendingIntent.getBroadcast(context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            try { update(context, manager, id); }
            catch (Exception failure) { Log.w(TAG, "Lỗi dựng RemoteViews cho widget " + id, failure); }
        }
        try { RefreshJob.ensurePeriodic(context); } catch (Exception ignored) { }
        try { fetchInBroadcast(context, false); } catch (Exception ignored) { }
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
        try { update(context, manager, id); }
        catch (Exception failure) { Log.w(TAG, "Lỗi cập nhật kích thước widget " + id, failure); }
    }

    @Override public void onDisabled(Context context) {
        try { RefreshJob.cancel(context); } catch (Exception ignored) { }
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
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) {
            try { update(context, manager, id); }
            catch (Exception failure) { Log.w(TAG, "Lỗi render widget " + id, failure); }
        }
    }

    static void setInitialPage(Context context, String mode) {
        int page = "tomorrow".equals(mode) ? 1 : 0;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) WidgetStore.savePage(context, id, page);
        renderAll(context);
    }

    // Chỉ thao tác trực tiếp lên các ID có sẵn trong widget_schedule.xml.
    // Các dòng lịch được addView 1 tầng vào khung chứa tĩnh sau khi removeAllViews đúng khung đó.
    private static void fillPage(RemoteViews widget, Context context, ScheduleData.Pair pair, WidgetStore.Feed feed,
                                 LocalDate date, boolean isTomorrow, int max, int id) {
        ScheduleData.Day day = ScheduleData.day(feed.data, pair, date);
        String dayLabel = isTomorrow ? "Ngày mai" : "Hôm nay";
        int pageId = isTomorrow ? R.id.page_tomorrow : R.id.page_today;
        int headingId = isTomorrow ? R.id.heading_tomorrow : R.id.heading_today;
        int dateId = isTomorrow ? R.id.date_tomorrow : R.id.date_today;
        int infoId = isTomorrow ? R.id.info_tomorrow : R.id.info_today;
        int rowsId = isTomorrow ? R.id.widget_rows_tomorrow : R.id.widget_rows_today;
        int footerId = isTomorrow ? R.id.footer_tomorrow : R.id.footer_today;

        widget.setTextViewText(headingId, isTomorrow ? "Lịch ngày mai" : "Lịch hôm nay");
        widget.setTextViewText(dateId, ScheduleData.label(date));
        widget.setTextViewText(infoId, pair == null ? day.status(null, false)
            : pair.title() + " · " + dayLabel + " · " + day.status(pair, feed.fromDisk));
        widget.setContentDescription(infoId, pair == null ? "Chưa chọn lớp"
            : pair.code() + ". " + dayLabel + ". " + day.status(pair, feed.fromDisk));

        widget.removeAllViews(rowsId);
        widget.setTextViewText(footerId, "");
        widget.setViewVisibility(footerId, View.GONE);

        if (day.lines.isEmpty()) {
            String emptyText = day.empty(pair);
            if (isTomorrow && emptyText != null) emptyText = emptyText.replace("hôm nay", "ngày mai");
            widget.setTextViewText(footerId, emptyText);
            widget.setViewVisibility(footerId, View.VISIBLE);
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
                widget.addView(rowsId, row);
            }
            if (day.lines.size() > shown.size()) {
                widget.setTextViewText(footerId, "+" + (day.lines.size() - shown.size()) + " mục · Chạm để xem lịch đầy đủ");
                widget.setViewVisibility(footerId, View.VISIBLE);
            }
        }

        String urlSuffix = isTomorrow ? "&day=tomorrow" : "";
        Intent open = pair == null ? new Intent(context, SetupActivity.class)
            : new Intent(Intent.ACTION_VIEW, Uri.parse(ScheduleData.SITE + "#widget=" + pair.code() + urlSuffix));
        int openRequestCode = id * 100 + (isTomorrow ? 4 : 3);
        widget.setOnClickPendingIntent(pageId, PendingIntent.getActivity(context, openRequestCode, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    private static void update(Context context, AppWidgetManager manager, int id) {
        ScheduleData.Pair pair = WidgetStore.pair(context);
        WidgetStore.Feed feed = WidgetStore.read(context);
        LocalDate today = ScheduleData.dayVN(Instant.now());
        Bundle size = manager.getAppWidgetOptions(id);
        int height = size == null ? 180 : size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180);
        if (height <= 0) height = 180;
        int max = Math.max(2, Math.min(7, (height - 120) / 25));

        RemoteViews widget = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        fillPage(widget, context, pair, feed, today, false, max, id);
        fillPage(widget, context, pair, feed, today.plusDays(1), true, max, id);

        int shown = WidgetStore.page(context, id, WidgetStore.dayMode(context));
        showPage(widget, shown);
        widget.setOnClickPendingIntent(R.id.widget_prev, flipIntent(context, id, -1));
        widget.setOnClickPendingIntent(R.id.widget_next, flipIntent(context, id, 1));
        widget.setOnClickPendingIntent(R.id.widget_refresh, RefreshReceiver.refreshIntent(context));
        manager.updateAppWidget(id, widget);
    }
}
