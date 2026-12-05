package ru.callbridge.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

final class CallNotifications {
 private static final String INCOMING = "incoming-calls";
 private static final String ONGOING = "ongoing-calls";
 private static final int NOTICE = 210;

 private CallNotifications() {}

 private static PendingIntent intent(Context context, String id, String action) {
  Intent intent = new Intent(context, CallActionReceiver.class)
   .setData(Uri.parse("callbridge:action/" + id + "/" + action))
   .putExtra("id", id).putExtra("action", action);
  return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
 }

 static void update(Context context, BridgeInCallService.Session session) {
  String id = session.id;
  String state = session.state();
  if (state.equals("ended")) { remove(context, id); return; }
  NotificationManager manager = context.getSystemService(NotificationManager.class);
  if (manager == null || !manager.areNotificationsEnabled()) return;
  var incoming = new NotificationChannel(INCOMING, "Входящие звонки", NotificationManager.IMPORTANCE_HIGH);
  incoming.setSound(null, null);
  manager.createNotificationChannel(incoming);
  manager.createNotificationChannel(new NotificationChannel(ONGOING, "Текущие звонки", NotificationManager.IMPORTANCE_LOW));

  boolean ringing = state.equals("ringing");
  Intent open = new Intent(context, CallActivity.class).setData(Uri.parse("callbridge:call/" + id))
   .putExtra("id", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
  PendingIntent screen = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
  String number = session.number().isBlank() ? "Номер скрыт" : session.number();
  var notice = new Notification.Builder(context, ringing ? INCOMING : ONGOING)
   .setSmallIcon(android.R.drawable.sym_call_incoming).setContentTitle(number).setContentIntent(screen)
   .setContentText(ringing ? "Входящий вызов" : "Текущий вызов").setCategory(Notification.CATEGORY_CALL)
   .setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true).setOngoing(true);
  PendingIntent hangup = intent(context, id, ringing ? "reject" : "hangup");
  if (ringing && (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())) notice.setFullScreenIntent(screen, true);
  if (Build.VERSION.SDK_INT >= 31) {
   var person = new Person.Builder().setName(number).setImportant(true).build();
   notice.setStyle(ringing ? Notification.CallStyle.forIncomingCall(person, hangup, intent(context, id, "answer"))
    : Notification.CallStyle.forOngoingCall(person, hangup));
  } else {
   notice.addAction(new Notification.Action.Builder(null, ringing ? "Отклонить" : "Завершить", hangup).build());
   if (ringing) notice.addAction(new Notification.Action.Builder(null, "Принять", intent(context, id, "answer")).build());
  }
  manager.notify(id, NOTICE, notice.build());
 }

 static void remove(Context context, String id) {
  var manager = context.getSystemService(NotificationManager.class);
  if (manager != null) manager.cancel(id, NOTICE);
 }
}
