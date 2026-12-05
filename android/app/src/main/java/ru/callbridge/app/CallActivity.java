package ru.callbridge.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.telecom.Call;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.lang.ref.WeakReference;

public class CallActivity extends Activity {
 private static WeakReference<CallActivity> visible = new WeakReference<>(null);
 private String id;

 @Override protected void onCreate(Bundle state) {
  super.onCreate(state);
  id = getIntent().getStringExtra("id");
 }

 @Override protected void onNewIntent(Intent intent) {
  super.onNewIntent(intent);
  id = intent.getStringExtra("id");
  render();
 }

 @Override protected void onStart() {
  super.onStart();
  visible = new WeakReference<>(this);
  render();
 }

 @Override protected void onStop() {
  if (visible.get() == this) visible.clear();
  super.onStop();
 }

 static void refreshVisible() {
  CallActivity activity = visible.get();
  if (activity != null) activity.render();
 }

 private void render() {
  var service = BridgeInCallService.current;
  var session = service == null ? null : service.session(id);
  if (session == null || session.state().equals("ended")) { finish(); return; }
  boolean ringing = session.state().equals("ringing");
  LinearLayout layout = DialActivity.layout(this);
  var title = new TextView(this);
  title.setText(ringing ? "Входящий вызов" : "Текущий вызов");
  title.setTextSize(20);
  title.setTextColor(0xff171717);
  title.setGravity(Gravity.CENTER_HORIZONTAL);
  layout.addView(title);
  var number = new TextView(this);
  number.setText(session.number().isBlank() ? "Номер скрыт" : session.number());
  number.setTextSize(28);
  number.setTextColor(0xff171717);
  number.setGravity(Gravity.CENTER_HORIZONTAL);
  layout.addView(number);
  if (ringing) button(layout, "Принять вызов", () -> service.action(id, "answer"));
  button(layout, ringing ? "Отклонить" : "Завершить звонок", () -> service.action(id, ringing ? "reject" : "hangup"));
  if (!ringing && (session.call.getState() == Call.STATE_HOLDING || session.call.getDetails().can(Call.Details.CAPABILITY_HOLD))) {
   button(layout, session.call.getState() == Call.STATE_HOLDING ? "Продолжить разговор" : "Удержать", () -> service.action(id, "hold"));
  }
  if (session.call.getState() == Call.STATE_ACTIVE) {
   button(layout, "Клавиатура", () -> {
    var digits = new LinearLayout(this);
    digits.setOrientation(LinearLayout.VERTICAL);
    for (String row : new String[]{"123", "456", "789", "*0#"}) {
     var keys = new LinearLayout(this);
     for (char key : row.toCharArray()) {
      var text = new Button(this);
      text.setText(String.valueOf(key));
      text.setOnClickListener(v -> {
       session.call.playDtmfTone(key);
       text.postDelayed(session.call::stopDtmfTone, 150);
      });
      keys.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
     }
     digits.addView(keys);
    }
    new android.app.AlertDialog.Builder(this).setTitle("Клавиатура").setView(digits)
     .setPositiveButton("Готово", null).show();
   });
  }
  setContentView(layout);
 }

 private void button(LinearLayout layout, String label, Runnable action) {
  var button = new Button(this);
  button.setText(label);
  button.setOnClickListener(view -> action.run());
  layout.addView(button);
 }
}
