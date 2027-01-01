package vn.lichhoc.widget;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class RefreshReceiver extends BroadcastReceiver {
    static final String ACTION_REFRESH = "vn.lichhoc.widget.REFRESH";
    static final String ACTION_PINNED = "vn.lichhoc.widget.PINNED";

    static PendingIntent refreshIntent(Context context) {
        Intent reload = new Intent(context, RefreshReceiver.class).setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(context, 0, reload, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent pinCallback(Context context) {
        Intent pinned = new Intent(context, RefreshReceiver.class).setAction(ACTION_PINNED);
        return PendingIntent.getBroadcast(context, 1, pinned, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        try {
            if (ACTION_PINNED.equals(action)) {
                Toast.makeText(context, "Đã thêm widget Lịch học hôm nay ra màn hình chính!", Toast.LENGTH_LONG).show();
                ScheduleWidget.renderAll(context);
                RefreshJob.ensurePeriodic(context);
                trigger(context, true);
                return;
            }
            if (ACTION_REFRESH.equals(action)) {
                ScheduleWidget.renderAll(context);
                RefreshJob.ensurePeriodic(context);
                trigger(context, true);
            }
        } catch (Exception ignored) { }
    }

    private void trigger(Context context, boolean manual) {
        Future<?> work = WidgetStore.refresh(context, manual);
        if (work == null) {
            RefreshJob.request(context, manual);
            return;
        }
        final PendingResult pending = goAsync();
        if (pending == null) return;
        new Thread(() -> {
            try { work.get(8, TimeUnit.SECONDS); }
            catch (Exception ignored) { }
            finally { try { pending.finish(); } catch (Exception ignored) { } }
        }, "widget-refresh-receiver").start();
    }
}
