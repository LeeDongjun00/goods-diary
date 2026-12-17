package com.leedongjun.goodsdiary;

import android.app.*;
import android.app.job.*;
import android.content.*;
import org.json.*;
import java.util.concurrent.FutureTask;

public final class AlertsJob extends JobService {
    private static final int ID = 313;
    private static final String CHANNEL = "activity";
    private FutureTask<Void> task;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("alerts-"+BuildConfig.SERVICE_ORIGIN, MODE_PRIVATE);
    }

    static JSONObject configure(Context context,String session,JSONObject input) throws Exception {
        SharedPreferences store = prefs(context);
        if (!input.has("kinds"))
            return new JSONObject().put("kinds",new JSONArray(store.getString("kinds","[]")));
        JSONObject reply = Bridge.call("/api/alerts",input.toString(),session,store.getString("key",""));
        if (reply.getInt("status") != 200) throw new java.io.IOException();
        String key = new JSONObject(reply.getString("body")).getString("secret");
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        jobs.cancel(ID);
        context.getSystemService(NotificationManager.class).cancel(ID);
        store.edit().clear().putString("key",key).putString("kinds",input.getJSONArray("kinds").toString()).apply();
        if (!key.isEmpty() && jobs.schedule(new JobInfo.Builder(ID,new ComponentName(context,AlertsJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(900000L).setPersisted(true).build())
                != JobScheduler.RESULT_SUCCESS) throw new java.io.IOException();
        return new JSONObject().put("saved",true);
    }

    @Override public boolean onStartJob(JobParameters params) {
        task = new FutureTask<>(() -> {
            try {
                SharedPreferences store = prefs(this);
                String key = store.getString("key","");
                if (key.isEmpty()) return null;
                JSONObject response = Bridge.call("/api/alerts",null,"",key);
                if (!key.equals(store.getString("key","")) || Thread.currentThread().isInterrupted()) return null;
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (response.getInt("status") == 401) {
                    store.edit().clear().apply();
                    manager.cancel(ID);
                    getSystemService(JobScheduler.class).cancel(ID);
                } else if (response.getInt("status") == 200) {
                    JSONObject body = new JSONObject(response.getString("body"));
                    long latest = body.optLong("latest",0);
                    if (latest == 0) manager.cancel(ID);
                    else if (latest > store.getLong("latest",0) && manager.areNotificationsEnabled()) {
                        manager.createNotificationChannel(new NotificationChannel(CHANNEL,"뭐아요 소식",NotificationManager.IMPORTANCE_DEFAULT));
                        PendingIntent open = PendingIntent.getActivity(this,ID,new Intent(this,MainActivity.class)
                                .setAction("alerts"),PendingIntent.FLAG_IMMUTABLE);
                        manager.notify(ID,new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.status_bell)
                                .setContentTitle("뭐아요").setContentText("읽지 않은 알림 "+body.getInt("unread")+"건")
                                .setAutoCancel(true).setContentIntent(open).build());
                        store.edit().putLong("latest",latest).apply();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (!Thread.currentThread().isInterrupted()) jobFinished(params,false);
            }
            return null;
        });
        new Thread(task).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (task != null) task.cancel(true);
        return true;
    }
}
