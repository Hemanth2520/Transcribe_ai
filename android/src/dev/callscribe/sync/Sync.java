package dev.callscribe.sync;

import android.app.job.*;
import android.content.*;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.database.Cursor;
import java.net.*;
import java.io.*;
import java.util.*;
import java.text.DateFormat;

public class Sync extends JobService {
    // Some document providers notify observers when a file closes.
    // The persisted periodic job is the fallback when notifications are absent.
    static void watch(Context ctx){
        String folder=ctx.getSharedPreferences("sync",0).getString("folder",null);
        if(folder==null)return;
        try{
            Uri tree=Uri.parse(folder);
            Uri dir=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
            JobInfo.TriggerContentUri trigger=new JobInfo.TriggerContentUri(dir,JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS);
            ctx.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(12,new ComponentName(ctx,Sync.class))
                .addTriggerContentUri(trigger).setTriggerContentUpdateDelay(10000).setTriggerContentMaxDelay(60000)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        }catch(RuntimeException unavailable){ /* Periodic scan remains scheduled. */ }
    }
    Thread task;
    public boolean onStartJob(JobParameters params){
        task=new Thread(()->{
            boolean retry=scan(this);
            if(!Thread.currentThread().isInterrupted()){
                jobFinished(params,retry && params.getJobId()==11);
                watch(this);
            }
        });
        task.start();
        return true;
    }
    public boolean onStopJob(JobParameters params){
        if(task!=null)task.interrupt();
        return true;
    }
    static void send(String key,ContentResolver resolver,Uri file,String ext,long size,SharedPreferences prefs,String label)throws Exception{
        String[] config=key.split("#");
        HttpURLConnection conn=(HttpURLConnection)new URL(config[0]).openConnection();
        try{
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("Authorization","Bearer "+config[1]);
            if(file==null)conn.setRequestProperty("X-Check","1");
            else{
                conn.setRequestProperty("X-Extension",ext);
                conn.setRequestProperty("Content-Type","application/octet-stream");
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(size);
                try(InputStream in=resolver.openInputStream(file); OutputStream out=conn.getOutputStream()){
                    byte[] buf=new byte[32768];
                    int n,percent=0;long sent=0;
                    while((n=in.read(buf))!=-1){
                        if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                        out.write(buf,0,n);
                        sent+=n;
                        if(sent*100/size>=percent+10){
                            percent=(int)(sent*100/size);
                            prefs.edit().putString("status",label+" "+percent+"%").apply();
                        }
                    }
                }
            }
            if(conn.getResponseCode()!=(file==null?200:202)||!"ok".equals(conn.getHeaderField("X-CallScribe")))
                throw new HttpFailure(conn.getResponseCode());
        }finally{conn.disconnect();}
    }
    static class HttpFailure extends IOException {
        int code;
        HttpFailure(int code){this.code=code;}
    }
    static String diagnostic(Exception e){
        if(e instanceof HttpFailure){
            int code=((HttpFailure)e).code;
            if(code==401||code==403)return "Key rejected. Pair again.";
            return "Server returned HTTP "+code+".";
        }
        if(e instanceof SecurityException||e instanceof FileNotFoundException)return "Check folder access and select the folder again.";
        if(e instanceof IOException)return "Network or file read failed. Check connectivity and retry.";
        return "Check the recording folder and reconnect.";
    }
    static final java.util.concurrent.atomic.AtomicBoolean busy=new java.util.concurrent.atomic.AtomicBoolean();
    static boolean scan(Context ctx){
        if(!busy.compareAndSet(false,true))return true;
        try{return perform(ctx);}finally{busy.set(false);}
    }
    static boolean perform(Context ctx){
        SharedPreferences p=ctx.getSharedPreferences("sync",0);
        String key;
        try{key=DeviceKey.read(p);}catch(Exception e){
            p.edit().putString("status","Cannot unlock connection key. Pair again.").apply();
            return false;
        }
        String sealed=p.getString("sealed","");
        if(key==null)return false;
        try{
            Uri tree=Uri.parse(p.getString("folder",""));
            ContentResolver resolver=ctx.getContentResolver();
            send(key,resolver,null,null,0,p,"");
            Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
            boolean history=p.getBoolean("importOlder",false);
            int skipped=0,failed=0,index=0;
            String last="";
            Set<String> stale=new HashSet<>();
            for(String k:p.getAll().keySet())if(k.startsWith("sent:")||k.startsWith("retry:"))stale.add(k);
            List<String[]> candidates=new ArrayList<>();
            String[] columns={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
            try(Cursor c=resolver.query(children,columns,null,null,null)){
                if(c==null||c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)||c.getExtras().containsKey(DocumentsContract.EXTRA_ERROR))throw new FileNotFoundException();
                while(c.moveToNext()){
                    String name=c.getString(1);
                    long size=c.getLong(2),modified=c.getLong(3);
                    String marker="sent:"+c.getString(0)+":"+size+":"+modified;
                    stale.remove(marker);
                    stale.remove("retry:"+marker);
                    if((!history && modified<=p.getLong("since",Long.MAX_VALUE))||size<=0||name==null||name.startsWith("."))continue;
                    String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                    if(size>24000000||!ext.matches("aac|acc|amr|mp3|wav|m4a|mp4|webm")){skipped++;continue;}
                    if(!p.contains(marker))candidates.add(new String[]{c.getString(0),marker,ext,""+size,""+modified,name});
                }
            }
            if(!sealed.equals(p.getString("sealed",null)))return false;
            SharedPreferences.Editor cleanup=p.edit();
            for(String k:stale)cleanup.remove(k);
            cleanup.apply();
            if(!candidates.isEmpty()){
                p.edit().putString("status","Waiting for "+candidates.size()+" recording(s) to finish…").apply();
                Thread.sleep(12000);
            }
            for(String[] entry:candidates){
                if(!sealed.equals(p.getString("sealed",null)))return false;
                String retry="retry:"+entry[1];
                int attempt=p.getInt(retry,0)+1;
                String label="Uploading "+(++index)+"/"+candidates.size()+" (attempt "+attempt+")";
                try{
                Uri doc=DocumentsContract.buildDocumentUriUsingTree(tree,entry[0]);
                try(Cursor c=resolver.query(doc,columns,null,null,null)){
                    if(c==null||!c.moveToFirst()||c.getLong(2)!=Long.parseLong(entry[3])||c.getLong(3)!=Long.parseLong(entry[4]))throw new IOException();
                }
                send(key,resolver,doc,entry[2],Long.parseLong(entry[3]),p,label);
                if(sealed.equals(p.getString("sealed",null)))p.edit().remove(retry).putBoolean(entry[1],true).putInt("total",p.getInt("total",0)+1).apply();
                }catch(IOException e){
                    if(Thread.currentThread().isInterrupted()||!sealed.equals(p.getString("sealed",null)))return true;
                    if(e instanceof HttpFailure&&(((HttpFailure)e).code==401||((HttpFailure)e).code==403))throw e;
                    failed++;
                    last=entry[5]+" (attempt "+attempt+"): "+diagnostic(e);
                    p.edit().putInt(retry,attempt).apply();
                }
            }
            if(failed>0&&sealed.equals(p.getString("sealed",null))){
                p.edit().putString("status",failed+" pending retry. "+last).apply();
                return true;
            }
            if(history && sealed.equals(p.getString("sealed",null)))p.edit().remove("importOlder").apply();
            if(sealed.equals(p.getString("sealed",null)))p.edit().putString("status","Checked "+DateFormat.getTimeInstance().format(new Date())+
                " • "+p.getInt("total",0)+" uploaded"+(skipped>0?" • "+skipped+" unsupported or too large":"")).apply();
            return false;
        }catch(Exception e){
            if(sealed.equals(p.getString("sealed",null)))p.edit().putString("status",diagnostic(e)).apply();
            return true;
        }
    }
}
