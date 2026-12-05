package ru.callbridge.app;
import android.telecom.*;
import android.app.role.RoleManager;
public class ScreenService extends CallScreeningService {
 @Override public void onScreenCall(Call.Details d){
 if(d.getCallDirection()!=Call.Details.DIRECTION_INCOMING)return;
 respondToCall(d,new CallResponse.Builder().build());
 RoleManager roles=getSystemService(RoleManager.class);
 if(roles!=null&&roles.isRoleHeld(RoleManager.ROLE_DIALER))return;
 String number=d.getHandle()==null?"":d.getHandle().getSchemeSpecificPart();
 try{Delivery.enqueueIncoming(this,number);}catch(Exception ignored){}
 }
}
