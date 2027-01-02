package vn.lichhoc.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.time.Instant;
import java.time.LocalDate;

// Adapter collection cho StackView qua RemoteViewsService trên mọi Android 8–16 (API 26+).
// Factory chạy trong tiến trình app Lịch học, dựng thẻ bằng tài nguyên của app — cách mà launcher
// MIUI/HyperOS trên Android 12–16 hỗ trợ ổn định (tránh lỗi trống thẻ của RemoteCollectionItems).
public final class ScheduleStackService extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(), intent);
    }

    static final class Factory implements RemoteViewsService.RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private ScheduleData.Pair pair;
        private WidgetStore.Feed feed;
        private int maxRows = 2;
        private int widthDp = 250;
        private int heightDp = 180;

        Factory(Context context, Intent intent) {
            this.context = context.getApplicationContext();
            this.widgetId = intent == null ? -1 : intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
            load();
        }

        private void load() {
            pair = WidgetStore.pair(context);
            feed = WidgetStore.read(context);
            int height = 180, width = 250;
            try {
                Bundle opts = AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
                if (opts != null) {
                    height = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180);
                    width = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
                }
            } catch (Exception ignored) { }
            if (height <= 0) height = 180;
            if (width <= 0) width = 250;
            widthDp = width;
            heightDp = height;
            maxRows = ScheduleWidget.maxRows(height);
        }

        @Override public void onCreate() { load(); }
        @Override public void onDataSetChanged() { load(); }
        @Override public void onDestroy() { }
        @Override public int getCount() { return 2; }

        @Override public RemoteViews getViewAt(int position) {
            LocalDate today = ScheduleData.dayVN(Instant.now());
            boolean tomorrow = position == 1;
            LocalDate date = tomorrow ? today.plusDays(1) : today;
            return ScheduleWidget.buildCard(context, pair, feed, date, tomorrow, maxRows, widthDp, heightDp);
        }

        @Override public RemoteViews getLoadingView() {
            return ScheduleWidget.buildCard(context, pair, feed, ScheduleData.dayVN(Instant.now()), false, maxRows, widthDp, heightDp);
        }

        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean hasStableIds() { return true; }
    }
}
