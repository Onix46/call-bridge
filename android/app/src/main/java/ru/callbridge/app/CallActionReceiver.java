package ru.callbridge.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CallActionReceiver extends BroadcastReceiver {
 @Override public void onReceive(Context context, Intent intent) {
  var service = BridgeInCallService.current;
  String action = intent.getStringExtra("action");
  if (service != null && action != null) service.action(intent.getStringExtra("id"), action);
 }
}
