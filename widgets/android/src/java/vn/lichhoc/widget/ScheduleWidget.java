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
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class ScheduleWidget extends AppWidgetProvider {
    private static final String MIUI_UPDATE = "miui.appwidget.action.APPWIDGET_UPDATE";
    private static final String ACTION_FLIP = "vn.lichhoc.widget.FLIP";
    private static final String EXTRA_ID = "widget-id";
    private static final String EXTRA_DIR = "flip-dir";

    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_FLIP.equals(intent.getAction())) {
            int id = intent.getIntExtra(EXTRA_ID, -1);
            int dir = intent.getIntExtra(EXTRA_DIR, 1);
            if (id >= 0) flip(context, id, dir);
            return;
        }
        if (intent != null && MIUI_UPDATE.equals(intent.getAction())) {
            renderAll(context);
            RefreshJob.ensurePeriodic(context);
            fetchInBroadcast(context, false);
            return;
        }
        super.onReceive(context, intent);
    }

    private static void flip(Context context, int id, int dir) {
        int current = WidgetStore.page(context, id, WidgetStore.dayMode(context));
        int next = (current + (dir < 0 ? -1 : 1) + 2) % 2;
        WidgetStore.savePage(context, id, next);
        RemoteViews patch = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        showPage(patch, next);
        AppWidgetManager.getInstance(context).partiallyUpdateAppWidget(id, patch);
    }

    // Chỉ dùng setViewVisibility/setText — các action RemoteViews được hỗ trợ chắc chắn.
    private static void showPage(RemoteViews views, int page) {
        views.setViewVisibility(R.id.page_today, page == 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.page_tomorrow, page == 1 ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.widget_dots, dots(page));
        views.setContentDescription(R.id.widget_dots, page == 0 ? "Trang hôm nay, 1 trên 2" : "Trang ngày mai, 2 trên 2");
    }

    private static String dots(int page) { return page == 0 ? "● ○" : "○ ●"; }

    private static PendingIntent flipIntent(Context context, int id, int dir) {
        Intent intent = new Intent(context, ScheduleWidget.class).setAction(ACTION_FLIP)
            .putExtra(EXTRA_ID, id).putExtra(EXTRA_DIR, dir);
        return PendingIntent.getBroadcast(context, id * 10 + (dir > 0 ? 1 : 0), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
        RefreshJob.ensurePeriodic(context);
        fetchInBroadcast(context, false);
    }

    private void fetchInBroadcast(Context context, boolean manual) {
        if (WidgetStore.pair(context) == null) return;
        Future<?> work = WidgetStore.refresh(context, manual);
        if (work == null) {
            RefreshJob.request(context, manual);
            return;
        }
        final PendingResult pending = goAsync();
        new Thread(() -> {
            try { work.get(8, TimeUnit.SECONDS); }
            catch (Exception ignored) { }
            finally { pending.finish(); }
        }, "widget-update-fetch").start();
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        update(context, manager, id);
    }

    @Override public void onDisabled(Context context) { RefreshJob.cancel(context); }

    @Override public void onDeleted(Context context, int[] ids) {
        for (int id : ids) WidgetStore.forgetPage(context, id);
    }

    private static int[] all(Context context, AppWidgetManager manager) {
        return manager.getAppWidgetIds(new ComponentName(context, ScheduleWidget.class));
    }

    static boolean hasWidgets(Context context) {
        return all(context, AppWidgetManager.getInstance(context)).length > 0;
    }

    static void renderAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) update(context, manager, id);
    }

    static void setInitialPage(Context context, String mode) {
        int page = "tomorrow".equals(mode) ? 1 : 0;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : all(context, manager)) WidgetStore.savePage(context, id, page);
        renderAll(context);
    }

    private static RemoteViews page(Context context, ScheduleData.Pair pair, WidgetStore.Feed feed,
                                    LocalDate date, boolean isTomorrow, int max, int requestCode) {
        ScheduleData.Day day = ScheduleData.day(feed.data, pair, date);
        String dayLabel = isTomorrow ? "Ngày mai" : "Hôm nay";
        int layout = isTomorrow ? R.layout.widget_page_tomorrow : R.layout.widget_page_today;
        int rootId = isTomorrow ? R.id.page_tomorrow : R.id.page_today;
        RemoteViews page = new RemoteViews(context.getPackageName(), layout);
        page.setTextViewText(R.id.widget_heading, isTomorrow ? "Lịch ngày mai" : "Lịch hôm nay");
        page.setTextViewText(R.id.widget_date, ScheduleData.label(date));
        page.setTextViewText(R.id.widget_info, pair == null ? day.status(null, false) : pair.title() + " · " + dayLabel + " · " + day.status(pair, feed.fromDisk));
        page.setContentDescription(R.id.widget_info, pair == null ? "Chưa chọn lớp" : pair.code() + ". " + dayLabel + ". " + day.status(pair, feed.fromDisk));
        page.removeAllViews(R.id.widget_rows);
        page.setViewVisibility(R.id.widget_footer, View.GONE);
        if (day.lines.isEmpty()) {
            String emptyText = day.empty(pair);
            if (isTomorrow && emptyText != null) emptyText = emptyText.replace("hôm nay", "ngày mai");
            page.setTextViewText(R.id.widget_footer, emptyText);
            page.setViewVisibility(R.id.widget_footer, View.VISIBLE);
        } else {
            List<ScheduleData.Line> shown = new ArrayList<>(day.lines.subList(0, Math.min(max, day.lines.size())));
            if (pair != null && pair.hasGrade() && shown.size() >= 2 && shown.stream().allMatch(row -> row.grade == shown.get(0).grade)) {
                day.lines.stream().filter(row -> row.grade != shown.get(0).grade).findFirst().ifPresent(row -> shown.set(shown.size() - 1, row));
            }
            for (ScheduleData.Line line : shown) {
                RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
                row.setTextViewText(R.id.row_class, line.classCode);
                row.setTextColor(R.id.row_class, Color.parseColor(line.grade ? "#22576D" : "#245538"));
                row.setInt(R.id.row_root, "setBackgroundResource", line.grade ? R.drawable.row_grade : R.drawable.row_k43);
                row.setTextViewText(R.id.row_subject, line.title);
                row.setTextViewText(R.id.row_period, line.period());
                page.addView(R.id.widget_rows, row);
            }
            if (day.lines.size() > shown.size()) {
                page.setTextViewText(R.id.widget_footer, "+" + (day.lines.size() - shown.size()) + " mục · Chạm để xem lịch đầy đủ");
                page.setViewVisibility(R.id.widget_footer, View.VISIBLE);
            }
        }
        String urlSuffix = isTomorrow ? "&day=tomorrow" : "";
        Intent open = pair == null ? new Intent(context, SetupActivity.class)
            : new Intent(Intent.ACTION_VIEW, Uri.parse(ScheduleData.SITE + "#widget=" + pair.code() + urlSuffix));
        page.setOnClickPendingIntent(rootId, PendingIntent.getActivity(context, requestCode, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return page;
    }

    private static void update(Context context, AppWidgetManager manager, int id) {
        ScheduleData.Pair pair = WidgetStore.pair(context);
        WidgetStore.Feed feed = WidgetStore.read(context);
        LocalDate today = ScheduleData.dayVN(Instant.now());
        Bundle size = manager.getAppWidgetOptions(id);
        int height = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 150);
        int max = Math.max(2, Math.min(8, (height - 100) / 25));
        RemoteViews widget = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        widget.addView(R.id.widget_pages, page(context, pair, feed, today, false, max, id * 10));
        widget.addView(R.id.widget_pages, page(context, pair, feed, today.plusDays(1), true, max, id * 10 + 1));
        int shown = WidgetStore.page(context, id, WidgetStore.dayMode(context));
        showPage(widget, shown);
        widget.setOnClickPendingIntent(R.id.widget_prev, flipIntent(context, id, -1));
        widget.setOnClickPendingIntent(R.id.widget_next, flipIntent(context, id, 1));
        widget.setOnClickPendingIntent(R.id.widget_refresh, RefreshReceiver.refreshIntent(context));
        manager.updateAppWidget(id, widget);
    }
}
