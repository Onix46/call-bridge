package ru.callbridge.app;

import android.content.Context;
import android.net.Uri;
import android.provider.ContactsContract;
import androidx.work.*;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

public class Delivery extends Worker {
 public Delivery(Context context, WorkerParameters parameters) { super(context, parameters); }

 public static void enqueue(Context context, String phone) {
  enqueue(context, phone, false);
 }

 public static void enqueueIncoming(Context context, String phone) {
  enqueue(context, phone, true);
 }

 private static void enqueue(Context context, String phone, boolean incoming) {
  enqueue(context, phone, incoming, UUID.randomUUID().toString());
 }

 static void enqueue(Context context, String phone, boolean incoming, String id) {
  long time = System.currentTimeMillis();
  if (incoming) IncomingCallStatus.received(context, id, time);
  Data data = new Data.Builder().putString("phone", phone).putString("id", id)
   .putLong("time", time).putBoolean("incoming", incoming).build();
  OneTimeWorkRequest.Builder builder = new OneTimeWorkRequest.Builder(Delivery.class).setInputData(data);
  if (android.os.Build.VERSION.SDK_INT >= 31) {
   builder.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST);
  }
  try {
   WorkManager.getInstance(context).enqueue(builder.build());
  } catch (RuntimeException error) {
   if (incoming) IncomingCallStatus.update(context, id, IncomingCallStatus.Stage.QUEUE_FAILED);
   throw error;
  }
 }

 private void stage(IncomingCallStatus.Stage stage) {
  Data data = getInputData();
  String id = data.getString("id");
  if (data.getBoolean("incoming", false) && id != null) {
   IncomingCallStatus.update(getApplicationContext(), id, stage);
  }
 }

 @Override public Result doWork() {
  Data data = getInputData();
  long time = data.getLong("time", 0);
  if (System.currentTimeMillis() - time > 120000) {
   stage(IncomingCallStatus.Stage.EXPIRED);
   return Result.failure();
  }
  var prefs = getApplicationContext().getSharedPreferences("settings", 0);
  String base = prefs.getString("url", ""), token = prefs.getString("token", "");
  if (!base.startsWith("https://") || token.isEmpty()) {
   stage(IncomingCallStatus.Stage.UNPAIRED);
   return Result.failure();
  }

  stage(IncomingCallStatus.Stage.SENDING);
  String phone = data.getString("phone"), name = "";
  try (var cursor = getApplicationContext().getContentResolver().query(
    Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phone)),
    new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
   if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
  } catch (Exception ignored) {}

  HttpURLConnection connection = null;
  try {
   JSONObject event = new JSONObject();
   event.put("id", data.getString("id"));
   event.put("phone", phone);
   event.put("name", name);
   event.put("time", time);
   connection = (HttpURLConnection) new URL(base + "/call").openConnection();
   connection.setInstanceFollowRedirects(false);
   connection.setConnectTimeout(4000);
   connection.setReadTimeout(4000);
   connection.setRequestMethod("POST");
   connection.setRequestProperty("Authorization", "Bearer " + token);
   connection.setRequestProperty("Content-Type", "application/json");
   connection.setDoOutput(true);
   try (var out = connection.getOutputStream()) {
    out.write(event.toString().getBytes(StandardCharsets.UTF_8));
   }
   int code = connection.getResponseCode();
   if (code >= 200 && code < 300) {
    stage(IncomingCallStatus.Stage.ACCEPTED);
    return Result.success();
   }
   stage(IncomingCallStatus.Stage.GATEWAY_REJECTED);
   return code >= 500 ? Result.retry() : Result.failure();
  } catch (Exception ignored) {
   stage(IncomingCallStatus.Stage.CONNECTION_FAILED);
   return Result.retry();
  } finally {
   if (connection != null) connection.disconnect();
  }
 }
}
