package ru.callbridge.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.telephony.TelephonyManager;

/** PHONE_STATE is a protected system broadcast. Android 9 delivers two variants. */
public class PieCallReceiver extends BroadcastReceiver {
 static String[] permissions() {
  return new String[]{Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG};
 }

 static boolean permitted(Context context) {
  for (String permission : permissions()) {
   if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) return false;
  }
  return true;
 }

 @Override public void onReceive(Context context, Intent intent) {
  if (Build.VERSION.SDK_INT != 28 || !TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) return;
  if (!TelephonyManager.EXTRA_STATE_RINGING.equals(intent.getStringExtra(TelephonyManager.EXTRA_STATE))) return;
  // Only the numbered variant has this key. An explicitly empty number is a private call.
  if (!intent.hasExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) || !permitted(context)) return;
  if (context.getSharedPreferences("settings", Context.MODE_PRIVATE).getString("token", "").isEmpty()) return;
  String number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
  PendingResult pending = goAsync();
  try {
   Delivery.enqueueIncoming(context, number == null ? "" : number)
    .getResult().addListener(pending::finish, Runnable::run);
  } catch (RuntimeException error) {
   pending.finish();
  }
 }
}
