package ru.callbridge.app;

import android.content.Context;
import android.content.SharedPreferences;

final class IncomingCallStatus {
 enum Stage {
  RECEIVED("Android передал звонок. Ожидается отправка."),
  SENDING("Приложение отправляет событие в локальный шлюз."),
  ACCEPTED("Локальный шлюз принял событие."),
  QUEUE_FAILED("Не удалось поставить событие в очередь."),
  UNPAIRED("Телефон не привязан к локальному шлюзу."),
  EXPIRED("Истекло время отправки события."),
  CONNECTION_FAILED("Ошибка сети или сертификата. Ожидается повтор."),
  GATEWAY_REJECTED("Локальный шлюз отклонил событие.");

  final String message;
  Stage(String message) { this.message = message; }
 }

 private static SharedPreferences state(Context context) {
  return context.getSharedPreferences("incoming-call-status", Context.MODE_PRIVATE);
 }

 static synchronized void received(Context context, String id, long time) {
  state(context).edit().putString("id", id).putLong("time", time)
   .putString("message", Stage.RECEIVED.message).apply();
 }

 static synchronized void update(Context context, String id, Stage stage) {
  SharedPreferences status = state(context);
  if (id.equals(status.getString("id", ""))) {
   status.edit().putString("message", stage.message).apply();
  }
 }

 static synchronized String summary(Context context) {
  SharedPreferences status = state(context);
  long time = status.getLong("time", 0);
  if (time == 0) return "Android ещё не передал обычный входящий звонок.";
  String formatted = android.text.format.DateFormat.getTimeFormat(context).format(time);
  return formatted + " · " + status.getString("message", Stage.RECEIVED.message);
 }
}
