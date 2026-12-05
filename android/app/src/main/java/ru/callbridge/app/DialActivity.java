package ru.callbridge.app;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.telecom.TelecomManager;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

public class DialActivity extends Activity {
 static LinearLayout layout(Context context) {
  var layout = new LinearLayout(context);
  layout.setOrientation(LinearLayout.VERTICAL);
  layout.setBackgroundColor(0xffffffff);
  int padding = Math.round(24 * context.getResources().getDisplayMetrics().density);
  layout.setPadding(padding, padding, padding, padding);
  return layout;
 }

 @Override protected void onCreate(Bundle state) {
  super.onCreate(state);
  var layout = layout(this);
  var number = new EditText(this);
  number.setSingleLine(true);
  number.setInputType(InputType.TYPE_CLASS_PHONE);
  number.setHint("Номер телефона");
  Uri address = getIntent().getData();
  if (address != null && "tel".equals(address.getScheme())) number.setText(address.getSchemeSpecificPart());
  layout.addView(number);
  var call = new Button(this);
  call.setText("Позвонить");
  layout.addView(call);
  var status = new TextView(this);
  layout.addView(status);
  call.setOnClickListener(view -> {
   String value = number.getText().toString().trim();
   if (value.isEmpty()) { status.setText("Введите номер"); return; }
   try {
    getSystemService(TelecomManager.class).placeCall(Uri.fromParts("tel", value, null), new Bundle());
    finish();
   } catch (RuntimeException error) { status.setText("Android не разрешил начать вызов"); }
  });
  setContentView(layout);
 }
}
