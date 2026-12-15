package ru.callbridge.app;
import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
public class MainActivity extends Activity {
 private static final int REQUEST_CALL_SCREENING = 1;
 private static final int REQUEST_QR_SCAN = 789;
 private static final String CALL_SCREENING_GUIDE =
  "В списке Android выберите Call Bridge и подтвердите выбор. Это нужно для показа входящих звонков в виджете.";
 private SharedPreferences prefs;
 private LinearLayout root,setup,advanced,working;
 private TextView status,roleStatus,roleGuide,contactsStatus,incomingStatus;
 private EditText url,code;
 private Button scan,connect,find,check,disconnect,callScreeningButton;
 private LocalDiscovery discovery;
 private boolean busy=false,pendingCallScreening=false;
 private int generation=0;
 private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
 private boolean alive(){return !isFinishing()&&!isDestroyed();}
 private boolean paired(){return prefs.getString("token","").matches("[a-f0-9]{64}")&&prefs.getString("url","").startsWith("https://");}
 private TextView text(LinearLayout parent,String value,int size,boolean bold){
  TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(Color.rgb(28,36,49));if(bold)t.setTypeface(null,Typeface.BOLD);
  t.setPadding(0,dp(6),0,dp(8));parent.addView(t);return t;
 }
 private LinearLayout section(){LinearLayout l=new LinearLayout(this);l.setOrientation(1);l.setPadding(0,dp(10),0,dp(10));root.addView(l);return l;}
 private Button button(LinearLayout parent,String label,boolean primary,Runnable action){
  Button b=new Button(this);b.setText(label);b.setAllCaps(false);b.setTextSize(15);b.setMinHeight(dp(48));b.setTextColor(primary?Color.WHITE:Color.rgb(37,76,151));
  GradientDrawable bg=new GradientDrawable();bg.setColor(primary?Color.rgb(37,99,235):Color.rgb(235,241,251));bg.setCornerRadius(dp(10));b.setBackground(bg);
  LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(6),0,dp(6));parent.addView(b,lp);b.setOnClickListener(v->action.run());return b;
 }
 private void message(String s){status.setText(s);}
 private void setBusy(boolean b){busy=b;for(Button x:new Button[]{scan,connect,find,check,disconnect})if(x!=null)x.setEnabled(!b);}
 private void refresh(){
  boolean p=paired();setup.setVisibility(p?View.GONE:View.VISIBLE);working.setVisibility(p?View.VISIBLE:View.GONE);
  boolean pie=android.os.Build.VERSION.SDK_INT==28;
  boolean granted=pie?PieCallReceiver.permitted(this):ScreeningRole.granted(this);
  boolean available=pie||ScreeningRole.available(this);
  roleStatus.setText(granted?"Определение звонков включено":available?"Требуется разрешение на определение звонков":"Определение звонков недоступно.");
  roleGuide.setText(pie?"Разрешите доступ к телефону и журналу вызовов. Это нужно Android 9, чтобы передать номер текущего звонка. Call Bridge не читает историю звонков.":CALL_SCREENING_GUIDE);
  roleGuide.setVisibility(available&&!granted?View.VISIBLE:View.GONE);
  callScreeningButton.setVisibility(available&&!granted?View.VISIBLE:View.GONE);
  incomingStatus.setText(IncomingCallStatus.summary(this));
  contactsStatus.setText(checkSelfPermission(android.Manifest.permission.READ_CONTACTS)==PackageManager.PERMISSION_GRANTED?"Контакты: доступ разрешён":"Контакты: доступ не предоставлен (необязательно)");
 }
 @Override protected void onResume(){super.onResume();if(prefs!=null&&roleStatus!=null){refresh();if(paired())PhonePresence.start(this);}}
 @Override protected void onDestroy(){generation++;if(discovery!=null)discovery.cancel();super.onDestroy();}
 private static String validAddress(String raw)throws Exception{
  URI u=new URI(raw.trim());
  if(!"https".equals(u.getScheme())||u.getHost()==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||!(u.getPath().isEmpty()||u.getPath().equals("/"))||u.getPort()==0||u.getPort()>65535)throw new Exception();
  return u.getScheme()+"://"+u.getRawAuthority();
 }
 private static JSONObject response(HttpsURLConnection c,int limit)throws Exception{
  if(c.getResponseCode()!=200)throw new Exception("HTTP "+c.getResponseCode());
  try(var in=c.getInputStream()){java.io.ByteArrayOutputStream buf=new java.io.ByteArrayOutputStream();byte[] chunk=new byte[512];int n;while((n=in.read(chunk))!=-1){buf.write(chunk,0,n);if(buf.size()>limit)throw new Exception();}return new JSONObject(buf.toString("UTF-8"));}
 }
 private void verifyServer(String address,boolean discovered){
  if(busy)return;setBusy(true);int g=++generation;message("Проверяем защищённое соединение…");
  new Thread(()->{boolean ok=false;HttpsURLConnection c=null;try{String origin=validAddress(address);c=GatewayTls.open(origin,"/health",origin.equals(prefs.getString("url",""))?prefs.getString("gatewayFingerprint",""):"");JSONObject j=response(c,1024);ok="call-bridge".equals(j.optString("service"))&&j.optInt("version")==1;}catch(Exception ignored){}finally{if(c!=null)c.disconnect();}
   final boolean result=ok;runOnUiThread(()->{if(!alive()||g!=generation)return;setBusy(false);if(result&&discovered){url.setText(address);code.setText("");advanced.setVisibility(View.VISIBLE);}message(result?(discovered?"Сервер доступен. Отсканируйте QR-код или введите приглашение.":"Сервер доступен по HTTPS. Для проверки доставки используйте тестовый звонок."):"Сервер недоступен или сертификат не подтверждён. Проверьте Wi-Fi и доверие к сертификату.");});
  }).start();
 }
 private void findServer(){
  if(busy)return;setBusy(true);message("Поиск сервера…");discovery=new LocalDiscovery(this);
  discovery.start(addresses->{if(!alive())return;setBusy(false);if(addresses.isEmpty()){message("Сервер не найден. Используйте QR-код или проверьте Wi-Fi.");return;}
   String[] choices=addresses.toArray(new String[0]);new AlertDialog.Builder(this).setTitle("Найденные серверы").setItems(choices,(d,i)->verifyServer(choices[i],true)).setNegativeButton("Отмена",null).show();
  });
 }
 @Override public void onWindowFocusChanged(boolean hasFocus){
  super.onWindowFocusChanged(hasFocus);
  if(hasFocus&&pendingCallScreening)requestCallScreening();
 }
 private void requestCallScreening(){
  pendingCallScreening=false;
  if(android.os.Build.VERSION.SDK_INT==28){
   if(PieCallReceiver.permitted(this)){refresh();return;}
   if(prefs.getBoolean("askedPiePermissions",false)){
    for(String permission:PieCallReceiver.permissions()){
     if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED&&!shouldShowRequestPermissionRationale(permission)){
      new AlertDialog.Builder(this).setMessage("Для показа номера разрешите доступ к телефону и журналу вызовов в настройках приложения.")
       .setPositiveButton("Открыть настройки",(dialog,which)->startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+getPackageName()))))
       .setNegativeButton("Позже",null).show();
      return;
     }
    }
   }
   requestPermissions(PieCallReceiver.permissions(),3);
   return;
  }
  if(!ScreeningRole.available(this)||ScreeningRole.granted(this)){refresh();return;}
  try{
   startActivityForResult(ScreeningRole.request(this),REQUEST_CALL_SCREENING);
  }catch(ActivityNotFoundException e){
   message("Откройте настройки Android: Приложения по умолчанию → Определитель номера и спам. Выберите Call Bridge.");
  }
 }
 @android.annotation.TargetApi(29)
 private static class ScreeningRole {
  static boolean granted(Context c){
   RoleManager r=c.getSystemService(RoleManager.class);
   return r!=null&&r.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
  }
  static boolean available(Context c){
   RoleManager r=c.getSystemService(RoleManager.class);
   return r!=null&&r.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING);
  }
  static Intent request(Context c){
   return c.getSystemService(RoleManager.class).createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING);
  }
 }
 private void scanQr(){
  if(busy)return;
  Intent i=new Intent(this,com.journeyapps.barcodescanner.CaptureActivity.class);i.setAction("com.google.zxing.client.android.SCAN");i.putExtra("SCAN_FORMATS","QR_CODE");i.putExtra("BEEP_ENABLED",false);startActivityForResult(i,REQUEST_QR_SCAN);
 }
 @Override protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);refresh();
  if(request==REQUEST_CALL_SCREENING){
   boolean granted=android.os.Build.VERSION.SDK_INT>=29&&ScreeningRole.granted(this);
   message(granted?"Call Bridge выбран для определения входящих звонков.":
    "Call Bridge пока не выбран. Нажмите «Разрешить определение звонков» и выберите Call Bridge в списке Android.");
   return;
  }
  if(request!=REQUEST_QR_SCAN||result!=RESULT_OK||data==null||busy)return;
  try{String raw=data.getStringExtra("SCAN_RESULT");if(raw==null||raw.length()>4096)throw new Exception();
   JSONObject j=new JSONObject(raw);if(j.getInt("v")!=1||!"phones".equals(j.getString("kind")))throw new Exception();
   String address=validAddress(j.getString("address")),invitation=j.getString("code");if(!invitation.matches("[a-f0-9]{32}"))throw new Exception();
   String fingerprint=j.optString("sha256","");
   if(j.has("sha256")&&!fingerprint.matches("[0-9a-f]{64}"))throw new Exception();
   new AlertDialog.Builder(this).setTitle("Подключить телефон?").setMessage("Локальный сервер: "+address+"\n\nПодтвердите адрес шлюза, показанного в вашей локальной панели.").setPositiveButton("Подключить",(d,i)->pair(address,invitation,fingerprint)).setNegativeButton("Отмена",null).show();
  }catch(Exception e){message("Некорректный QR-код Call Bridge.");}
 }
 private void pair(String raw,String invitation,String fingerprint){
  if(busy||paired())return;
  final String address;
  try{address=validAddress(raw);if(!invitation.matches("[a-f0-9]{32}"))throw new Exception();}catch(Exception e){message("Проверьте адрес и одноразовый код.");return;}
  setBusy(true);int g=++generation;message("Подключение телефона…");
  new Thread(()->{HttpsURLConnection c=null;String key=null;try{
   c=GatewayTls.open(address,"/pair",fingerprint);c.setRequestMethod("POST");c.setRequestProperty("Content-Type","application/json");c.setDoOutput(true);
   JSONObject body=new JSONObject();body.put("kind","phones");body.put("code",invitation);
   try(var out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
   String k=response(c,4096).getString("token");if(k.matches("[a-f0-9]{64}"))key=k;
  }catch(Exception ignored){}finally{if(c!=null)c.disconnect();}
   final String received=key;
   // Persist successful pairing even if Android recreates the activity during the request.
   if(received!=null){
    prefs.edit().putString("url",address).putString("gatewayFingerprint",fingerprint).putString("token",received).apply();
    PhonePresence.start(this);
   }
   runOnUiThread(()->{
    if(!alive()||g!=generation)return;
    setBusy(false);
    if(received==null){
     message(fingerprint.isEmpty()?"Для подключения без системного сертификата откройте новый QR-код в Call Bridge Server 0.60.3 или новее.":"Проверьте, что телефон подключён к той же сети, и откройте новый QR-код.");
     return;
    }
    code.setText("");
    url.setText("");
    advanced.setVisibility(View.GONE);
    refresh();
    message("Телефон привязан.");
    pendingCallScreening=true;
    if(hasWindowFocus())requestCallScreening();
   });
  }).start();
 }
 @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==3&&g.length>0)prefs.edit().putBoolean("askedPiePermissions",true).apply();refresh();}
 @Override public void onCreate(Bundle b){
  super.onCreate(b);prefs=getSharedPreferences("settings",0);getWindow().setStatusBarColor(Color.rgb(245,247,251));getWindow().setNavigationBarColor(Color.rgb(245,247,251));getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
  ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);root=new LinearLayout(this);root.setOrientation(1);root.setPadding(dp(22),dp(28),dp(22),dp(22));root.setBackgroundColor(Color.rgb(245,247,251));scroll.addView(root);setContentView(scroll);
  text(root,"Call Bridge",28,true);text(root,"Подключение телефона · тестовая версия",14,false);
  status=text(root,paired()?"Телефон привязан. Проверьте соединение.":"Подключите телефон к серверу организации.",15,true);
  setup=section();text(setup,"1. Подключение",20,true);text(setup,"Откройте QR-код телефона в локальной панели Call Bridge Server.",15,false);
  scan=button(setup,"Сканировать QR-код",true,this::scanQr);
  advanced=new LinearLayout(this);advanced.setOrientation(1);advanced.setVisibility(View.GONE);
  button(setup,"Другие способы подключения",false,()->advanced.setVisibility(advanced.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));setup.addView(advanced);
  url=new EditText(this);url.setSingleLine(true);url.setHint("https://192.168.1.10:8765");url.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);advanced.addView(url);
  code=new EditText(this);code.setSingleLine(true);code.setHint("Одноразовый код");code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);advanced.addView(code);
  find=button(advanced,"Найти сервер",false,this::findServer);connect=button(advanced,"Подключиться",true,()->pair(url.getText().toString(),code.getText().toString().trim(),""));
  working=section();text(working,"Ваш телефон",20,true);check=button(working,"Проверить соединение",false,()->verifyServer(prefs.getString("url",""),false));
  button(working,"Отправить тестовый звонок",true,()->{if(!busy&&paired()){Delivery.enqueue(this,"+79000000000");message("Тестовое событие поставлено в очередь. Проверьте виджет.");}});
  text(working,"Последний обычный входящий звонок",14,true);
  incomingStatus=text(working,"",14,false);
  disconnect=button(working,"Отключить телефон",false,()->{if(busy)return;new AlertDialog.Builder(this).setTitle("Отключить телефон?").setMessage("Для повторного подключения понадобится новое приглашение.").setPositiveButton("Отключить",(d,i)->{generation++;prefs.edit().remove("url").remove("gatewayFingerprint").remove("token").apply();PhonePresence.stop(this);refresh();message("Телефон отключён на этом устройстве.");}).setNegativeButton("Отмена",null).show();});
  LinearLayout permissions=section();text(permissions,"2. Разрешения Android",20,true);roleStatus=text(permissions,"",14,false);
  roleGuide=text(permissions,CALL_SCREENING_GUIDE,14,false);
  callScreeningButton=button(permissions,"Разрешить определение звонков",true,this::requestCallScreening);
  contactsStatus=text(permissions,"",14,false);button(permissions,"Разрешить доступ к контактам",false,()->requestPermissions(new String[]{android.Manifest.permission.READ_CONTACTS},2));
  text(root,"Звонки остаются обычными SIM-звонками. Рабочие данные передаются только локальному серверу.",13,false);refresh();
 }
}
