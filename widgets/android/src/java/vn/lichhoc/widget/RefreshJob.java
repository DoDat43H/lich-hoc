package vn.lichhoc.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.PersistableBundle;
import java.util.concurrent.Future;

public final class RefreshJob extends JobService {
    private static final int PERIODIC=10653, NOW=10654;
    static void ensurePeriodic(Context context) {
        if (WidgetStore.pair(context)==null || !ScheduleWidget.hasWidgets(context)) return;
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if (scheduler!=null && scheduler.getPendingJob(PERIODIC)==null) {
            scheduler.schedule(new JobInfo.Builder(PERIODIC,new ComponentName(context,RefreshJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(60*60*1000L).build());
        }
    }
    static void request(Context context, boolean manual) {
        if (WidgetStore.pair(context)==null) return;
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if (scheduler==null || scheduler.getPendingJob(NOW)!=null) return;
        PersistableBundle extras=new PersistableBundle(); extras.putBoolean("manual",manual);
        scheduler.schedule(new JobInfo.Builder(NOW,new ComponentName(context,RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExtras(extras).build());
    }
    static void cancel(Context context) {
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(scheduler!=null){ scheduler.cancel(PERIODIC); scheduler.cancel(NOW); }
    }
    @Override public boolean onStartJob(JobParameters params) {
        if (WidgetStore.pair(this)==null) return false;
        Future<?> work=WidgetStore.refresh(this,params.getExtras().getBoolean("manual",false));
        if (work==null) return false;
        new Thread(() -> {
            try { work.get(); } catch (Exception ignored) { }
            jobFinished(params,false);
        },"widget-timetable-job").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return false; }
}
