package ru.callbridge.app;
import android.app.*;
import android.app.role.RoleManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.widget.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONObject;
public class MainActivity extends Activity {
 private static final int REQUEST_CALL_SCREENING = 1;
 private static final int REQUEST_QR_SCAN = 789;
 private static final String CALL_SCREENING_GUIDE =
  "В списке Android выберите Call Bridge и подтвердите выбор. Это нужно для показа входящих звонков в виджете.";
 private static final int INK=0xff25272c;
 private static final int MUTED=0xff5d616b;
 private static final int SURFACE=0xfff6f7f8;
 private static final int BORDER=0xffe6e7ea;
 private SharedPreferences prefs;
 private LinearLayout root,setup,advanced,working,permissions,diagnostics;
 private TextView status,nextStepTitle,nextStepHint,incomingStatus;
 private EditText url,code;
 private Button scan,connect,find,check,disconnect,callScreeningButton,test,contactsButton,manual;
 private LocalDiscovery discovery;
 private boolean busy=false;
 private int generation=0;
 private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
 private boolean alive(){return !isFinishing()&&!isDestroyed();}
 private boolean paired(){return PhonePresence.isPaired(this);}
 private TextView text(LinearLayout parent,String value,int size,boolean bold){
  TextView view=new TextView(this);
  view.setText(value);
  view.setTextSize(size);
  view.setTextColor(bold?INK:MUTED);
  view.setPadding(0,dp(3),0,dp(6));
  if(bold)view.setTypeface(null,Typeface.BOLD);
  parent.addView(view);
  return view;
 }
 private GradientDrawable surface(int color,int border){
  GradientDrawable shape=new GradientDrawable();
  shape.setColor(color);
  shape.setCornerRadius(dp(14));
  if(border!=0)shape.setStroke(dp(1),border);
  return shape;
 }
 private LinearLayout section(){
  LinearLayout card=new LinearLayout(this);
  card.setOrientation(LinearLayout.VERTICAL);
  card.setPadding(dp(16),dp(15),dp(16),dp(13));
  card.setBackground(surface(Color.WHITE,BORDER));
  LinearLayout.LayoutParams layout=new LinearLayout.LayoutParams(-1,-2);
  layout.topMargin=dp(12);
  root.addView(card,layout);
  return card;
 }
 private Button button(LinearLayout parent,String label,boolean primary,Runnable action){
  Button view=new Button(this);
  view.setText(label);
  view.setAllCaps(false);
  view.setTextSize(15);
  view.setMinHeight(dp(48));
  view.setPadding(dp(12),dp(9),dp(12),dp(9));
  view.setTextColor(primary?Color.WHITE:INK);
  view.setStateListAnimator(null);
  view.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x33ffffff:0x16000000),
   surface(primary?INK:SURFACE,primary?0:BORDER),null));
  LinearLayout.LayoutParams layout=new LinearLayout.LayoutParams(-1,-2);
  layout.setMargins(0,dp(5),0,dp(5));
  parent.addView(view,layout);
  view.setOnClickListener(v->action.run());
  return view;
 }
 private void message(String value){status.setText(value);}
 private void setBusy(boolean value){
  busy=value;
  for(Button control:new Button[]{scan,connect,find,check,disconnect,callScreeningButton,test,contactsButton})
   control.setEnabled(!value);
 }
 private void refresh(){
  boolean linked=paired();
  RoleManager roles=getSystemService(RoleManager.class);
  boolean granted=roles!=null&&(roles.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)||roles.isRoleHeld(RoleManager.ROLE_DIALER));
  boolean available=roles!=null&&roles.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING);
  setup.setVisibility(linked?View.GONE:View.VISIBLE);
  permissions.setVisibility(linked&&!granted?View.VISIBLE:View.GONE);
  working.setVisibility(linked&&granted?View.VISIBLE:View.GONE);
  diagnostics.setVisibility(linked?View.VISIBLE:View.GONE);
  callScreeningButton.setVisibility(available?View.VISIBLE:View.GONE);
  if(!linked){
   nextStepTitle.setText("Подключите телефон");
   nextStepHint.setText("На компьютере откройте Call Bridge Server → «Телефоны» → «Подключить по QR».");
  }else if(!granted){
   nextStepTitle.setText("Разрешите определение звонков");
   nextStepHint.setText(available?CALL_SCREENING_GUIDE:"На этом телефоне Android не предлагает выбор определителя звонков.");
  }else{
   nextStepTitle.setText("Телефон подключён");
   nextStepHint.setText("Сделайте тестовый звонок и проверьте, что карточка появилась в виджете.");
  }
  incomingStatus.setText(IncomingCallStatus.summary(this));
  boolean canReadContacts=checkSelfPermission(android.Manifest.permission.READ_CONTACTS)==PackageManager.PERMISSION_GRANTED;
  contactsButton.setVisibility(canReadContacts?View.GONE:View.VISIBLE);
 }
 @Override protected void onResume(){super.onResume();if(prefs!=null&&nextStepTitle!=null){refresh();if(paired())PhonePresence.start(this);}}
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
 private static HttpsURLConnection open(String address,String path)throws Exception{
  HttpsURLConnection c=(HttpsURLConnection)new URL(address+path).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(5000);c.setReadTimeout(5000);c.setUseCaches(false);return c;
 }
 private void verifyServer(String address,boolean discovered){
  if(busy)return;
  boolean checkPairing=!discovered&&paired();
  String token=checkPairing?prefs.getString("token",""):"";
  setBusy(true);
  int request=++generation;
  message("Проверяем защищённое соединение…");
  new Thread(()->{
   boolean available=false;
   String result;
   HttpsURLConnection connection=null;
   try{
    connection=open(validAddress(address),checkPairing?"/phone-presence":"/health");
    if(checkPairing){
     connection.setRequestMethod("POST");
     connection.setRequestProperty("Authorization","Bearer "+token);
    }
    int http=connection.getResponseCode();
    if(checkPairing&&(http==401||http==403)){
     result="Сервер отклонил привязку. Проверьте, включён ли этот телефон в локальной панели.";
    }else{
     JSONObject body=response(connection,1024);
     available=checkPairing?body.optBoolean("ok"):
      "call-bridge".equals(body.optString("service"))&&body.optInt("version")==1;
     result=!available?"Сервер вернул неожиданный ответ.":
      discovered?"Сервер найден. Отсканируйте QR-код или введите приглашение.":
      "Сервер подтвердил телефон. Проверьте доставку тестовым звонком.";
    }
   }catch(SSLException certificate){
    result="Android не доверяет сертификату шлюза. Откройте раздел «Сеть» в локальной панели Call Bridge Server.";
   }catch(Exception unavailable){
    result="Сервер недоступен. Проверьте, что Call Bridge Server запущен, а устройства в одной сети.";
   }finally{
    if(connection!=null)connection.disconnect();
   }
   String feedback=result;
   boolean found=available&&discovered;
   runOnUiThread(()->{
    if(!alive()||request!=generation)return;
    setBusy(false);
    if(found){
     url.setText(address);
     code.setText("");
     showAdvanced(true);
    }
    message(feedback);
   });
  }).start();
 }
 private void showAdvanced(boolean show){
  advanced.setVisibility(show?View.VISIBLE:View.GONE);
  manual.setText(show?"Скрыть другие способы":"Другие способы подключения");
 }
 private void findServer(){
  if(busy)return;setBusy(true);message("Поиск сервера…");discovery=new LocalDiscovery(this);
  discovery.start(addresses->{if(!alive())return;setBusy(false);if(addresses.isEmpty()){message("Сервер не найден. Используйте QR-код или проверьте Wi-Fi.");return;}
   String[] choices=addresses.toArray(new String[0]);new AlertDialog.Builder(this).setTitle("Найденные серверы").setItems(choices,(d,i)->verifyServer(choices[i],true)).setNegativeButton("Отмена",null).show();
  });
 }
 private static final int REQUEST_DIALER=741;
 private static final int REQUEST_CALL_NOTIFICATIONS=742;
 private static final int REQUEST_SIM_ACCOUNT=743;
 private void requestDialer(){
  RoleManager roles=getSystemService(RoleManager.class);
  if(roles==null||!roles.isRoleAvailable(RoleManager.ROLE_DIALER)){
   message("Android не поддерживает выбор приложения «Телефон» на этом устройстве.");
   return;
  }
  if(roles.isRoleHeld(RoleManager.ROLE_DIALER)){
   prepareCallNotifications();
   return;
  }
  if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
   requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},REQUEST_CALL_NOTIFICATIONS);
   return;
  }
  new AlertDialog.Builder(this).setTitle("Управление вызовами с компьютера")
   .setMessage("Выберите Call Bridge приложением «Телефон». Кнопки будут доступны на рабочих местах, которым администратор направил звонки этого телефона. Звук остаётся на телефоне. Роль можно сменить в настройках Android.")
   .setPositiveButton("Продолжить",(dialog,choice)->startActivityForResult(roles.createRequestRoleIntent(RoleManager.ROLE_DIALER),REQUEST_DIALER))
   .setNegativeButton("Отмена",null).show();
 }
 private void prepareCallNotifications(){
  if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
   requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},REQUEST_CALL_NOTIFICATIONS);
  }else if(android.os.Build.VERSION.SDK_INT>=31&&checkSelfPermission(android.Manifest.permission.READ_PHONE_NUMBERS)!=PackageManager.PERMISSION_GRANTED){
   requestPermissions(new String[]{android.Manifest.permission.READ_PHONE_NUMBERS},REQUEST_SIM_ACCOUNT);
  }else if(android.os.Build.VERSION.SDK_INT>=34&&!getSystemService(android.app.NotificationManager.class).canUseFullScreenIntent()){
   message("Для вызовов на заблокированном экране разрешите полноэкранные уведомления Call Bridge в настройках Android.");
   try{startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,android.net.Uri.parse("package:"+getPackageName())));}
   catch(ActivityNotFoundException ignored){}
  }else{
   message("Управление звонками с компьютера включено.");
  }
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
  super.onRequestPermissionsResult(request,permissions,results);
  refresh();
  if(request==REQUEST_CALL_NOTIFICATIONS&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)requestDialer();
  if(request==REQUEST_SIM_ACCOUNT&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)prepareCallNotifications();
 }
 private void configureChannelNotifications(){
  new AlertDialog.Builder(this).setTitle("Уведомления MAX и VK")
   .setMessage("Android запрашивает доступ к уведомлениям устройства. Call Bridge проверяет только наличие активных уведомлений MAX, ВКонтакте и VK Мессенджера и передаёт их количество на локальный шлюз. Текст и имена отправителей не передаются. Сигнал виден рабочим местам, которым направлены звонки этого телефона.")
   .setPositiveButton("Открыть настройки",(dialog,choice)->{
    Intent settings=new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
    if(android.os.Build.VERSION.SDK_INT>=30){
     settings.setAction(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
     settings.putExtra(android.provider.Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,ChannelNotifications.component(this).flattenToString());
    }
    try{startActivity(settings);}
    catch(ActivityNotFoundException unavailable){
     try{startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));}
     catch(ActivityNotFoundException ignored){message("Откройте настройки Android → Доступ к уведомлениям.");}
    }
   }).setNegativeButton("Отмена",null).show();
 }
 private void requestCallScreening(){
  RoleManager roles=getSystemService(RoleManager.class);
  if(roles==null||!roles.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)
    ||roles.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)){
   refresh();
   return;
  }
  try{
   startActivityForResult(roles.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING),REQUEST_CALL_SCREENING);
  }catch(ActivityNotFoundException e){
   message("Откройте настройки Android: Приложения по умолчанию → Определитель номера и спам. Выберите Call Bridge.");
  }
 }
 private void scanQr(){
  if(busy)return;
  Intent i=new Intent(this,com.journeyapps.barcodescanner.CaptureActivity.class);i.setAction("com.google.zxing.client.android.SCAN");i.putExtra("SCAN_FORMATS","QR_CODE");i.putExtra("BEEP_ENABLED",false);startActivityForResult(i,REQUEST_QR_SCAN);
 }
 @Override protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);refresh();
  if(request==REQUEST_DIALER){
   RoleManager roles=getSystemService(RoleManager.class);
   if(roles!=null&&roles.isRoleHeld(RoleManager.ROLE_DIALER))prepareCallNotifications();
   return;
  }
  if(request==REQUEST_CALL_SCREENING){
   RoleManager roles=getSystemService(RoleManager.class);
   boolean granted=roles!=null&&roles.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
   message(granted?"Call Bridge выбран для определения входящих звонков.":
    "Call Bridge пока не выбран. Нажмите «Разрешить определение звонков» и выберите Call Bridge в списке Android.");
   return;
  }
  if(request!=REQUEST_QR_SCAN||result!=RESULT_OK||data==null||busy)return;
  try{String raw=data.getStringExtra("SCAN_RESULT");if(raw==null||raw.length()>2048)throw new Exception();
   JSONObject j=new JSONObject(raw);if(j.getInt("v")!=1||!"phones".equals(j.getString("kind")))throw new Exception();
   String address=validAddress(j.getString("address")),invitation=j.getString("code");if(!invitation.matches("[a-f0-9]{32}"))throw new Exception();
   new AlertDialog.Builder(this).setTitle("Подключить телефон?").setMessage("Локальный сервер: "+address+"\n\nПосле подключения в Call Bridge появится шаг с разрешением на определение звонков.").setPositiveButton("Подключить",(d,i)->pair(address,invitation)).setNegativeButton("Отмена",null).show();
  }catch(Exception e){message("Некорректный QR-код Call Bridge.");}
 }
 private void pair(String raw,String invitation){
  if(busy||paired())return;
  final String address;
  try{address=validAddress(raw);if(!invitation.matches("[a-f0-9]{32}"))throw new Exception();}catch(Exception e){message("Проверьте адрес и одноразовый код.");return;}
  setBusy(true);int g=++generation;message("Подключение телефона…");
  new Thread(()->{HttpsURLConnection c=null;String key=null;try{
   c=open(address,"/pair");c.setRequestMethod("POST");c.setRequestProperty("Content-Type","application/json");c.setDoOutput(true);
   JSONObject body=new JSONObject();body.put("kind","phones");body.put("code",invitation);
   try(var out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
   String k=response(c,4096).getString("token");if(k.matches("[a-f0-9]{64}"))key=k;
  }catch(Exception ignored){}finally{if(c!=null)c.disconnect();}
   final String received=key;
   // Persist successful pairing even if Android recreates the activity during the request.
   if(received!=null){
    prefs.edit().putString("url",address).putString("token",received).apply();
    PhonePresence.start(this);
   }
   runOnUiThread(()->{
    if(!alive()||g!=generation)return;
    setBusy(false);
    if(received==null){
     message("Подключение не выполнено. Проверьте сертификат и срок действия приглашения.");
     return;
    }
    code.setText("");
    url.setText("");
    showAdvanced(false);
    refresh();
    message("Телефон привязан.");
   });
  }).start();
 }
 @Override public void onCreate(Bundle savedState){
  super.onCreate(savedState);
  prefs=getSharedPreferences("settings",0);
  getWindow().getDecorView().setSystemUiVisibility(
   View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
  ScrollView scroll=new ScrollView(this);
  scroll.setFillViewport(true);
  scroll.setBackgroundColor(Color.WHITE);
  if(Build.VERSION.SDK_INT>=35){
   scroll.setOnApplyWindowInsetsListener((view,insets)->{
    var bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
    view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
    return insets;
   });
  }else{
   getWindow().setStatusBarColor(Color.WHITE);
   getWindow().setNavigationBarColor(Color.WHITE);
  }
  root=new LinearLayout(this);
  root.setOrientation(LinearLayout.VERTICAL);
  root.setPadding(dp(18),dp(20),dp(18),dp(24));
  scroll.addView(root);
  setContentView(scroll);

  LinearLayout brand=new LinearLayout(this);
  brand.setGravity(android.view.Gravity.CENTER_VERTICAL);
  ImageView icon=new ImageView(this);
  icon.setImageResource(ru.callbridge.app.R.drawable.ic_call_bridge);
  icon.setBackground(surface(INK,0));
  icon.setClipToOutline(true);
  LinearLayout.LayoutParams iconLayout=new LinearLayout.LayoutParams(dp(42),dp(42));
  iconLayout.rightMargin=dp(10);
  brand.addView(icon,iconLayout);
  text(brand,"Call Bridge",26,true);
  root.addView(brand);

  LinearLayout nextStep=section();
  nextStepTitle=text(nextStep,"",22,true);
  nextStepTitle.setAccessibilityHeading(true);
  nextStepHint=text(nextStep,"",15,false);
  status=text(nextStep,"",14,true);
  status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

  setup=new LinearLayout(this);
  setup.setOrientation(LinearLayout.VERTICAL);
  nextStep.addView(setup);
  scan=button(setup,"Сканировать QR-код",true,this::scanQr);
  advanced=new LinearLayout(this);
  advanced.setOrientation(LinearLayout.VERTICAL);
  advanced.setVisibility(View.GONE);
  manual=button(setup,"Другие способы подключения",false,()->
   showAdvanced(advanced.getVisibility()!=View.VISIBLE));
  setup.addView(advanced);
  text(advanced,"Адрес локального сервера",14,true);
  url=new EditText(this);
  url.setSingleLine(true);
  url.setHint("https://192.168.1.10:8765");
  url.setTextColor(INK);
  url.setHintTextColor(MUTED);
  url.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
  url.setContentDescription("Адрес локального сервера");
  advanced.addView(url);
  text(advanced,"Одноразовый код",14,true);
  code=new EditText(this);
  code.setSingleLine(true);
  code.setHint("Код из панели Call Bridge");
  code.setTextColor(INK);
  code.setHintTextColor(MUTED);
  code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
  code.setContentDescription("Одноразовый код");
  advanced.addView(code);
  find=button(advanced,"Найти сервер",false,this::findServer);
  connect=button(advanced,"Подключиться",true,()->pair(url.getText().toString(),code.getText().toString().trim()));

  permissions=new LinearLayout(this);
  permissions.setOrientation(LinearLayout.VERTICAL);
  nextStep.addView(permissions);
  callScreeningButton=button(permissions,"Разрешить определение звонков",true,this::requestCallScreening);
  working=new LinearLayout(this);
  working.setOrientation(LinearLayout.VERTICAL);
  nextStep.addView(working);
  test=button(working,"Отправить тестовый звонок",true,()->{
   if(!busy&&paired()){
    Delivery.enqueue(this,"+79000000000");
    message("Тестовое событие отправляется. Проверьте виджет.");
   }
  });

  diagnostics=section();
  text(diagnostics,"Подключение и диагностика",18,true).setAccessibilityHeading(true);
  button(diagnostics,"Управлять звонками с компьютера",false,this::requestDialer);
  button(diagnostics,"Набрать номер",false,()->startActivity(new Intent(Intent.ACTION_DIAL)));
  check=button(diagnostics,"Проверить соединение",false,()->verifyServer(prefs.getString("url",""),false));
  text(diagnostics,"Последний обычный входящий звонок",14,true);
  incomingStatus=text(diagnostics,"",14,false);
  LinearLayout settings=new LinearLayout(this);
  settings.setOrientation(LinearLayout.VERTICAL);
  settings.setVisibility(View.GONE);
  button(diagnostics,"Настройки телефона",false,()->settings.setVisibility(
   settings.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE));
  diagnostics.addView(settings);
  contactsButton=button(settings,"Разрешить доступ к контактам",false,()->
   requestPermissions(new String[]{android.Manifest.permission.READ_CONTACTS},2));
  text(settings,"Доступ к контактам нужен, чтобы показывать сохранённые в телефоне имена.",14,false);
  button(settings,"Уведомления MAX и VK",false,this::configureChannelNotifications);
  disconnect=button(settings,"Отключить телефон",false,()->{
   if(busy)return;
   new AlertDialog.Builder(this).setTitle("Отключить телефон?")
    .setMessage("Для повторного подключения понадобится новое приглашение.")
    .setPositiveButton("Отключить",(dialog,index)->{
     generation++;
     prefs.edit().remove("url").remove("token").apply();
     PhonePresence.stop(this);
     refresh();
     message("Телефон отключён на этом устройстве.");
    }).setNegativeButton("Отмена",null).show();
  });
  refresh();
 }
}
