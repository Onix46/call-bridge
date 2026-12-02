package ru.callbridge.app;
import android.telecom.*;
public class ScreenService extends CallScreeningService {
 @Override public void onScreenCall(Call.Details d){
 if(d.getCallDirection()!=Call.Details.DIRECTION_INCOMING)return;
 respondToCall(d,new CallResponse.Builder().build());
 String number=d.getHandle()==null?"":d.getHandle().getSchemeSpecificPart();
 try{Delivery.enqueueIncoming(this,number);}catch(Exception ignored){}
 }
}
