package ru.callbridge.app;

import android.content.Context;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.Operation;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;

public class PhonePresence extends Worker {
 private static final String PERIODIC = "phone-presence";
 private static final String IMMEDIATE = "phone-presence-now";

 public PhonePresence(Context context, WorkerParameters parameters) {
  super(context, parameters);
 }

 static boolean isPaired(Context context) {
  var preferences = context.getSharedPreferences("settings", 0);
  return preferences.getString("url", "").startsWith("https://")
   && preferences.getString("token", "").matches("[a-f0-9]{64}");
 }

 public static Operation start(Context context) {
  Constraints network = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
  WorkManager manager = WorkManager.getInstance(context);
  manager.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP,
   new PeriodicWorkRequest.Builder(PhonePresence.class, 15, TimeUnit.MINUTES).setConstraints(network).build());
  return manager.enqueueUniqueWork(IMMEDIATE, ExistingWorkPolicy.REPLACE,
   new OneTimeWorkRequest.Builder(PhonePresence.class).setConstraints(network).build());
 }

 public static void stop(Context context) {
  WorkManager manager = WorkManager.getInstance(context);
  manager.cancelUniqueWork(PERIODIC);
  manager.cancelUniqueWork(IMMEDIATE);
 }

 private static byte[] notificationPayload() throws org.json.JSONException {
  org.json.JSONObject channels = null;
  try { channels = ChannelNotifications.snapshot(); }
  catch (RuntimeException unavailable) {}
  return new org.json.JSONObject().put("channels", channels==null?org.json.JSONObject.NULL:channels)
   .toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
 }

 @Override public Result doWork() {
  var preferences = getApplicationContext().getSharedPreferences("settings", 0);
  String base = preferences.getString("url", "");
  String token = preferences.getString("token", "");
  if (!base.startsWith("https://") || !token.matches("[a-f0-9]{64}")) return Result.success();
  HttpURLConnection connection = null;
  try {
   connection = (HttpURLConnection) new URL(base + "/phone-presence").openConnection();
   connection.setInstanceFollowRedirects(false);
   connection.setConnectTimeout(4000);
   connection.setReadTimeout(4000);
   connection.setRequestMethod("POST");
   connection.setRequestProperty("Authorization", "Bearer " + token);
   byte[] snapshot = notificationPayload();
   connection.setDoOutput(true);
   connection.setRequestProperty("Content-Type", "application/json");
   connection.setFixedLengthStreamingMode(snapshot.length);
   try (var output = connection.getOutputStream()) { output.write(snapshot); }
   int status = connection.getResponseCode();
   return status >= 500 ? Result.retry() : Result.success();
  } catch (Exception unavailable) {
   return Result.retry();
  } finally {
   if (connection != null) connection.disconnect();
  }
 }
}
