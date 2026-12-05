package ru.callbridge.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public class PhoneStartup extends BroadcastReceiver {
 @Override public void onReceive(Context context, Intent intent) {
  String action = intent.getAction();
  boolean restarting = Intent.ACTION_BOOT_COMPLETED.equals(action)
   || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
  if (!restarting || !PhonePresence.isPaired(context)) return;

  PendingResult pending = goAsync();
  try {
   PhonePresence.start(context).getResult().addListener(pending::finish, Runnable::run);
  } catch (RuntimeException error) {
   pending.finish();
   Log.w("CallBridge", "Could not schedule presence after restart");
  }
 }
}
