package vn.lichhoc.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;
import java.time.ZonedDateTime;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class RefreshReceiver extends BroadcastReceiver {
    static final String ACTION_REFRESH = "vn.lichhoc.widget.REFRESH";
    static final String ACTION_PINNED = "vn.lichhoc.widget.PINNED";
    static final String ACTION_MIDNIGHT = "vn.lichhoc.widget.MIDNIGHT";

    static PendingIntent midnightIntent(Context context) {
        Intent intent = new Intent(context, RefreshReceiver.class).setAction(ACTION_MIDNIGHT);
        return PendingIntent.getBroadcast(context, 2, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Đặt báo thức không chính xác (không cần quyền SET_EXACT_ALARM / SCHEDULE_EXACT_ALARM) chạy qua doze
    // vào ngay sau 0h sáng giờ Việt Nam để đổi nhãn "Hôm nay" / "Ngày mai" sang đúng ngày mới.
    static void ensureMidnightAlarm(Context context) {
        try {
            AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarm == null) return;
            long nextMidnight = ZonedDateTime.now(ScheduleData.ZONE).toLocalDate()
                .plusDays(1).atStartOfDay(ScheduleData.ZONE).plusSeconds(20).toInstant().toEpochMilli();
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextMidnight, midnightIntent(context));
        } catch (Exception ignored) { }
    }

    static void cancelMidnightAlarm(Context context) {
        try {
            AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarm != null) alarm.cancel(midnightIntent(context));
        } catch (Exception ignored) { }
    }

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
                ScheduleWidget.renderAll(context, true);
                RefreshJob.ensurePeriodic(context);
                trigger(context, true);
                return;
            }
            if (ACTION_MIDNIGHT.equals(action)) {
                ScheduleWidget.renderAll(context, false);
                RefreshJob.ensurePeriodic(context);
                ensureMidnightAlarm(context);
                if (WidgetStore.pair(context) != null) trigger(context, true);
                return;
            }
            if (ACTION_REFRESH.equals(action)) {
                ScheduleWidget.renderAll(context, true);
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
