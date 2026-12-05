package ru.callbridge.app;

import android.telecom.InCallService;
import android.os.Handler;
import android.os.Looper;
import android.telecom.Call;
import android.telecom.PhoneAccount;
import android.telecom.TelecomManager;
import android.telecom.VideoProfile;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import org.json.JSONArray;
import org.json.JSONObject;

public class BridgeInCallService extends InCallService {
 static BridgeInCallService current;
 private final Handler main = new Handler(Looper.getMainLooper());
 private final ScheduledExecutorService network = Executors.newSingleThreadScheduledExecutor();
 private final LinkedHashMap<String, Session> sessions = new LinkedHashMap<>();
 private final LinkedHashMap<String, Integer> ended = new LinkedHashMap<>();
 private final Call.Callback callback = new Call.Callback() {
  @Override public void onStateChanged(Call call, int state) { refresh(); }
  @Override public void onDetailsChanged(Call call, Call.Details details) { refresh(); }
 };
 private boolean polling;
 private boolean destroyed;

 static class Session {
  final String id = UUID.randomUUID().toString();
  final Call call;
  final boolean incoming;
  final boolean remote;
  String applied;

  Session(Call call, boolean remote) {
   this.call = call;
   incoming = call.getDetails().getCallDirection() == Call.Details.DIRECTION_INCOMING;
   this.remote = incoming && remote;
  }

  String number() {
   var details = call.getDetails();
   return details.getHandle() == null ? "" : details.getHandle().getSchemeSpecificPart();
  }

  String state() {
   return switch (call.getState()) {
    case Call.STATE_RINGING -> "ringing";
    case Call.STATE_ACTIVE, Call.STATE_HOLDING -> "active";
    case Call.STATE_DISCONNECTED, Call.STATE_DISCONNECTING -> "ended";
    default -> "other";
   };
  }
 }

 @Override public void onCreate() {
  super.onCreate();
  current = this;
 }

 @Override public void onCallAdded(Call call) {
  super.onCallAdded(call);
  Session session = new Session(call, isSim(call));
  sessions.put(session.id, session);
  call.registerCallback(callback, main);
  if (session.remote && PhonePresence.isPaired(this)) {
   try { Delivery.enqueue(this, session.number(), true, session.id); }
   catch (RuntimeException ignored) {}
  }
  refresh();
  poll();
 }

 private boolean isSim(Call call) {
  try {
   var manager = getSystemService(TelecomManager.class);
   var handle = call.getDetails().getAccountHandle();
   var account = manager == null || handle == null ? null : manager.getPhoneAccount(handle);
   return account != null && account.hasCapabilities(PhoneAccount.CAPABILITY_SIM_SUBSCRIPTION);
  } catch (SecurityException ignored) { return false; }
 }

 @Override public void onCallRemoved(Call call) {
  super.onCallRemoved(call);
  call.unregisterCallback(callback);
  for (Session session : new ArrayList<>(sessions.values())) {
   if (session.call != call) continue;
   sessions.remove(session.id);
   if (session.remote) ended.put(session.id, 0);
   CallNotifications.remove(this, session.id);
  }
  refresh();
  poll();
 }

 Session session(String id) { return sessions.get(id); }

 void action(String id, String action) {
  Session session = sessions.get(id);
  if (session == null) return;
  switch (action) {
   case "answer" -> {
    if (session.state().equals("ringing")) session.call.answer(VideoProfile.STATE_AUDIO_ONLY);
   }
   case "reject" -> {
    if (session.state().equals("ringing")) session.call.reject(false, null);
   }
   case "hangup" -> {
    if (session.state().equals("active") || session.state().equals("other")) session.call.disconnect();
   }
   case "hold" -> {
    if (session.call.getState() == Call.STATE_HOLDING) session.call.unhold();
    else if (session.call.getDetails().can(Call.Details.CAPABILITY_HOLD)) session.call.hold();
   }
   default -> {}
  }
 }

 private void refresh() {
  for (Session session : sessions.values()) CallNotifications.update(this, session);
  CallActivity.refreshVisible();
 }

 private void poll() {
  if (polling || destroyed) return;
  var prefs = getSharedPreferences("settings", 0);
  String base = prefs.getString("url", ""), token = prefs.getString("token", "");
  JSONArray calls = new JSONArray();
  var sentEnded = new ArrayList<String>();
  try {
   for (Session session : sessions.values()) {
    if (!session.remote) continue;
    calls.put(new JSONObject().put("id", session.id).put("state", session.state()).put("applied", session.applied));
   }
   for (String id : ended.keySet()) {
    calls.put(new JSONObject().put("id", id).put("state", "ended"));
    sentEnded.add(id);
   }
  } catch (org.json.JSONException ignored) { return; }
  if (calls.length() == 0) return;
  if (!base.startsWith("https://") || token.isEmpty()) {
   main.removeCallbacks(nextPoll);
   main.postDelayed(nextPoll, 1500);
   return;
  }
  polling = true;
  network.execute(() -> {
   JSONArray commands = LocalCallControl.exchange(base, token, calls);
   main.post(() -> {
    polling = false;
    if (destroyed) return;
    if (commands != null && token.equals(prefs.getString("token", "")) && base.equals(prefs.getString("url", ""))) {
     for (String id : sentEnded) ended.remove(id);
     for (int i = 0; i < commands.length(); i++) {
      JSONObject command = commands.optJSONObject(i);
      if (command == null) continue;
      Session session = sessions.get(command.optString("call"));
      String request = command.optString("id"), action = command.optString("action");
      if (session == null || !session.remote || request.isEmpty() || request.equals(session.applied)) continue;
      boolean allowed = switch (action) {
       case "answer", "reject" -> session.state().equals("ringing");
       case "hangup" -> session.state().equals("active");
       default -> false;
      };
      if (allowed) {
       try { action(session.id, action); }
       catch (RuntimeException ignored) {}
      }
      session.applied = request;
     }
    } else {
     for (String id : sentEnded) {
      Integer failed = ended.get(id);
      if (failed == null) continue;
      if (failed >= 2) ended.remove(id);
      else ended.put(id, failed + 1);
     }
    }
    main.removeCallbacks(nextPoll);
    main.postDelayed(nextPoll, 850);
   });
  });
 }

 private final Runnable nextPoll = this::poll;

 @Override public void onDestroy() {
  destroyed = true;
  if (current == this) current = null;
  main.removeCallbacksAndMessages(null);
  network.shutdownNow();
  for (Session session : sessions.values()) {
   session.call.unregisterCallback(callback);
   CallNotifications.remove(this, session.id);
  }
  sessions.clear();
  CallActivity.refreshVisible();
  super.onDestroy();
 }
}
