package ru.callbridge.app;
import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import java.net.Inet4Address;
import java.util.ArrayDeque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.function.Consumer;
final class LocalDiscovery {
 private final NsdManager manager;
 private final Handler main=new Handler(Looper.getMainLooper());
 private final ArrayDeque<NsdServiceInfo> queue=new ArrayDeque<>();
 private final LinkedHashSet<String> addresses=new LinkedHashSet<>();
 private NsdManager.DiscoveryListener listener;
 private Consumer<List<String>> done;
 private boolean resolving,stopping,started;
 private final Runnable timeout=()->finish();
 LocalDiscovery(Context context){manager=context.getSystemService(NsdManager.class);}
 void start(Consumer<List<String>> callback){
  if(listener!=null||resolving)throw new IllegalStateException("Search in progress");
  addresses.clear();queue.clear();done=callback;stopping=false;started=false;
  if(manager==null){finish();return;}
  listener=new NsdManager.DiscoveryListener(){
   public void onDiscoveryStarted(String type){main.post(()->{started=true;if(stopping)stopListener();});}
   public void onServiceFound(NsdServiceInfo s){main.post(()->{if(stopping||!s.getServiceType().replaceAll("[.]$","").equals("_callbridge._tcp"))return;if(queue.size()<16)queue.add(s);resolveNext();});}
   public void onServiceLost(NsdServiceInfo s){}
   public void onDiscoveryStopped(String type){main.post(()->{listener=null;});}
   public void onStartDiscoveryFailed(String type,int error){main.post(()->{listener=null;finish();});}
   public void onStopDiscoveryFailed(String type,int error){main.post(()->{listener=null;});}
  };
  try{manager.discoverServices("_callbridge._tcp.",NsdManager.PROTOCOL_DNS_SD,listener);main.postDelayed(timeout,10000);}catch(RuntimeException e){listener=null;finish();}
 }
 private void resolveNext(){
  if(stopping||resolving||queue.isEmpty())return;
  resolving=true;NsdServiceInfo s=queue.remove();
  try{manager.resolveService(s,new NsdManager.ResolveListener(){
   public void onResolveFailed(NsdServiceInfo service,int error){main.post(()->{resolving=false;resolveNext();});}
   public void onServiceResolved(NsdServiceInfo service){main.post(()->{
    resolving=false;
    if(!stopping&&service.getPort()==8765&&service.getHost() instanceof Inet4Address){
     String ip=service.getHost().getHostAddress();
     byte[] v=service.getAttributes().get("v"),a=service.getAttributes().get("ip");
     if(isPrivate(ip)&&v!=null&&a!=null&&"1".equals(new String(v,java.nio.charset.StandardCharsets.UTF_8))&&ip.equals(new String(a,java.nio.charset.StandardCharsets.UTF_8))&&addresses.size()<16)addresses.add("https://"+ip+":8765");
    }
    resolveNext();
   });}
  });}catch(RuntimeException e){resolving=false;resolveNext();}
 }
 static boolean isPrivate(String ip){return ip!=null&&ip.matches("(10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.]).+");}
 private void stopListener(){if(listener!=null&&started){started=false;try{manager.stopServiceDiscovery(listener);}catch(RuntimeException e){listener=null;}}}
 private void finish(){stopping=true;main.removeCallbacks(timeout);queue.clear();stopListener();Consumer<List<String>> cb=done;done=null;if(cb!=null)cb.accept(new java.util.ArrayList<>(addresses));}
 void cancel(){done=null;finish();}
}
