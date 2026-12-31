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

    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && MIUI_UPDATE.equals(intent.getAction())) {
            renderAll(context);
            RefreshJob.ensurePeriodic(context);
            fetchInBroadcast(context, false);
            return;
        }
        super.onReceive(context, intent);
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

    private static void update(Context context, AppWidgetManager manager, int id) {
        ScheduleData.Pair pair = WidgetStore.pair(context);
        String dayMode = WidgetStore.dayMode(context);
        boolean isTomorrow = "tomorrow".equals(dayMode);
        LocalDate date = isTomorrow ? ScheduleData.dayVN(Instant.now()).plusDays(1) : ScheduleData.dayVN(Instant.now());
        WidgetStore.Feed feed = WidgetStore.read(context);
        ScheduleData.Day day = ScheduleData.day(feed.data, pair, date);
        Bundle size = manager.getAppWidgetOptions(id);
        int height = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 150);
        int max = Math.max(2, Math.min(8, (height - 83) / 25));
        RemoteViews widget = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        widget.setTextViewText(R.id.widget_heading, isTomorrow ? "Lịch ngày mai" : "Lịch hôm nay");
        widget.setTextViewText(R.id.widget_date, ScheduleData.label(date));
        String dayLabel = isTomorrow ? "Ngày mai" : "Hôm nay";
        widget.setTextViewText(R.id.widget_info, pair == null ? day.status(null, false) : pair.title() + " · " + dayLabel + " · " + day.status(pair, feed.fromDisk));
        widget.setContentDescription(R.id.widget_info, pair == null ? "Chưa chọn lớp" : pair.code() + ". " + dayLabel + ". " + day.status(pair, feed.fromDisk));
        widget.removeAllViews(R.id.widget_rows);
        widget.setViewVisibility(R.id.widget_footer, View.GONE);
        if (day.lines.isEmpty()) {
            String emptyText = day.empty(pair);
            if (isTomorrow && emptyText != null) emptyText = emptyText.replace("hôm nay", "ngày mai");
            widget.setTextViewText(R.id.widget_footer, emptyText);
            widget.setViewVisibility(R.id.widget_footer, View.VISIBLE);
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
                widget.addView(R.id.widget_rows, row);
            }
            if (day.lines.size() > shown.size()) {
                widget.setTextViewText(R.id.widget_footer, "+" + (day.lines.size() - shown.size()) + " mục · Chạm để xem lịch đầy đủ");
                widget.setViewVisibility(R.id.widget_footer, View.VISIBLE);
            }
        }
        String urlSuffix = isTomorrow ? "&day=tomorrow" : "";
        Intent open = pair == null ? new Intent(context, SetupActivity.class) : new Intent(Intent.ACTION_VIEW, Uri.parse(ScheduleData.SITE + "#widget=" + pair.code() + urlSuffix));
        widget.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        widget.setOnClickPendingIntent(R.id.widget_refresh, RefreshReceiver.refreshIntent(context));
        manager.updateAppWidget(id, widget);
    }
}
