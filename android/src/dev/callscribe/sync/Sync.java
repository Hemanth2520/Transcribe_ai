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
    static void send(String key,ContentResolver resolver,Uri file,String ext,long size)throws Exception{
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
                    int n;
                    while((n=in.read(buf))!=-1){
                        if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                        out.write(buf,0,n);
                    }
                }
            }
            if(conn.getResponseCode()!=(file==null?200:202)||!"ok".equals(conn.getHeaderField("X-CallScribe")))
                throw new IOException();
        }finally{conn.disconnect();}
    }
    static synchronized boolean scan(Context ctx){
        SharedPreferences p=ctx.getSharedPreferences("sync",0);
        String key=p.getString("key",null);
        if(key==null)return false;
        try{
            Uri tree=Uri.parse(p.getString("folder",""));
            ContentResolver resolver=ctx.getContentResolver();
            send(key,resolver,null,null,0);
            Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
            boolean history=p.getBoolean("importOlder",false);
            int skipped=0;
            List<String[]> candidates=new ArrayList<>();
            String[] columns={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
            try(Cursor c=resolver.query(children,columns,null,null,null)){
                while(c.moveToNext()){
                    String name=c.getString(1);
                    long size=c.getLong(2),modified=c.getLong(3);
                    if((!history && modified<=p.getLong("since",Long.MAX_VALUE))||size<=0||name==null||name.startsWith("."))continue;
                    String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                    if(size>24000000||!ext.matches("aac|acc|amr|mp3|wav|m4a|mp4|webm")){skipped++;continue;}
                    String marker="sent:"+c.getString(0)+":"+size+":"+modified;
                    if(!p.contains(marker))candidates.add(new String[]{c.getString(0),marker,ext,""+size,""+modified});
                }
            }
            if(!candidates.isEmpty())Thread.sleep(12000);
            for(String[] entry:candidates){
                if(!key.equals(p.getString("key",null)))return false;
                Uri doc=DocumentsContract.buildDocumentUriUsingTree(tree,entry[0]);
                try(Cursor c=resolver.query(doc,columns,null,null,null)){
                    if(!c.moveToFirst()||c.getLong(2)!=Long.parseLong(entry[3])||c.getLong(3)!=Long.parseLong(entry[4]))continue;
                }
                send(key,resolver,doc,entry[2],Long.parseLong(entry[3]));
                if(key.equals(p.getString("key",null)))p.edit().putBoolean(entry[1],true).putInt("total",p.getInt("total",0)+1).apply();
            }
            if(history && key.equals(p.getString("key",null)))p.edit().remove("importOlder").apply();
            if(key.equals(p.getString("key",null)))p.edit().putString("status","Checked "+DateFormat.getTimeInstance().format(new Date())+
                " • "+p.getInt("total",0)+" uploaded"+(skipped>0?" • "+skipped+" unsupported or too large":"")).apply();
            return false;
        }catch(Exception e){
            if(key.equals(p.getString("key",null)))p.edit().putString("status","Sync failed. Check your network, server, key and folder permissions. Will retry.").apply();
            return true;
        }
    }
}
