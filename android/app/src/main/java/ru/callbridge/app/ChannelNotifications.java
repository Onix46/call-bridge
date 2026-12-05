package ru.callbridge.app;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONException;
import org.json.JSONObject;

public class ChannelNotifications extends NotificationListenerService {
 private static volatile ChannelNotifications connected;
 private final Handler main = new Handler(Looper.getMainLooper());
 private final Runnable report = () -> {
  if (PhonePresence.isPaired(this)) PhonePresence.start(this);
 };

 static ComponentName component(Context context) {
  return new ComponentName(context, ChannelNotifications.class);
 }

 private static String channel(String app) {
  return switch (app) {
   case "ru.oneme.app" -> "max";
   case "com.vkontakte.android", "com.vk.im" -> "vk";
   default -> "";
  };
 }

 static JSONObject snapshot() throws JSONException {
  ChannelNotifications listener = connected;
  if (listener == null) return null;
  StatusBarNotification[] active = listener.getActiveNotifications();
  if (active == null || connected != listener) return null;

  int max = 0, vk = 0;
  boolean maxSummary = false, vkSummary = false;
  for (StatusBarNotification item : active) {
   String channel = channel(item.getPackageName());
   if (channel.isEmpty() || item.isOngoing()) continue;
   Notification notice = item.getNotification();
   if (Notification.CATEGORY_CALL.equals(notice.category)
     || (notice.flags & Notification.FLAG_FOREGROUND_SERVICE) != 0) continue;
   boolean summary = (notice.flags & Notification.FLAG_GROUP_SUMMARY) != 0;
   if (channel.equals("max")) {
    if (summary) maxSummary = true;
    else max++;
   } else {
    if (summary) vkSummary = true;
    else vk++;
   }
  }
  return new JSONObject().put("max", Math.min(99, Math.max(max, maxSummary ? 1 : 0)))
   .put("vk", Math.min(99, Math.max(vk, vkSummary ? 1 : 0)));
 }

 @Override public void onListenerConnected() {
  connected = this;
  scheduleReport();
 }

 @Override public void onListenerDisconnected() {
  if (connected == this) connected = null;
  scheduleReport();
 }

 @Override public void onDestroy() {
  if (connected == this) {
   connected = null;
   report.run();
  }
  main.removeCallbacks(report);
  super.onDestroy();
 }

 @Override public void onNotificationPosted(StatusBarNotification notification) {
  if (!channel(notification.getPackageName()).isEmpty()) scheduleReport();
 }

 @Override public void onNotificationRemoved(StatusBarNotification notification) {
  if (!channel(notification.getPackageName()).isEmpty()) scheduleReport();
 }

 private void scheduleReport() {
  main.removeCallbacks(report);
  main.postDelayed(report, 500);
 }
}
