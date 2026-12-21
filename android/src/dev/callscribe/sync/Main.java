package dev.callscribe.sync;

import android.app.*;
import android.app.job.*;
import android.os.*;
import android.content.*;
import android.widget.*;
import android.view.*;
import android.text.InputType;
import java.net.URI;

public class Main extends Activity {
    SharedPreferences prefs;
    EditText link;
    TextView status;
    LinearLayout panel;
    CheckBox consent;
    Handler handler = new Handler(Looper.getMainLooper());
    final Runnable poll = new Runnable(){
        public void run(){
            refresh();
            if(prefs.contains("folder")) runSync();
            handler.postDelayed(this,30000);
        }
    };
    final SharedPreferences.OnSharedPreferenceChangeListener listener=(p,k)->{
        if("status".equals(k)) refresh();
    };
    void refresh(){
        status.setText(prefs.getString("status","No folder connected"));
    }
    void runSync(){
        new Thread(()->{
            Sync.scan(this);
            runOnUiThread(this::refresh);
        }).start();
    }
    TextView text(String content,int size,int color){
        TextView v=new TextView(this);
        v.setText(content);
        v.setTextSize(size);
        v.setTextColor(color);
        v.setPadding(0,25,0,20);
        panel.addView(v);
        return v;
    }
    void button(String title,View.OnClickListener click){
        Button b=new Button(this);
        b.setText(title);
        b.setAllCaps(false);
        b.setOnClickListener(click);
        b.setTextColor(0xffffffff);
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff6743dd));
        panel.addView(b,-1,-2);
    }
    public void onCreate(Bundle state){
        super.onCreate(state);
        prefs=getSharedPreferences("sync",0);
        ScrollView scroll=new ScrollView(this);
        panel=new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(54,130,54,120);
        scroll.addView(panel);
        setContentView(scroll);
        text("CallScribe Sync",28,0xff29234f);
        status=text("",16,0xff6242cc);
        text("1. Copy the connection key from Phone sync on your website. Only use your own trusted HTTPS server.",16,0xff333449);
        link=new EditText(this);
        link.setHint("Paste connection key");
        link.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        link.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        link.setSaveEnabled(false);
        panel.addView(link,-1,-2);
        text("2. Choose a dedicated call recording folder. New audio files in that folder will upload automatically for transcription. Supports AAC, AMR, ACC, MP3, M4A, WAV, MP4 and WebM up to 24 MB. Existing files are skipped unless you import them.",16,0xff333449);
        consent=new CheckBox(this);
        consent.setText("I have permission from everyone on the calls to record and upload them.");
        panel.addView(consent);
        button("Connect and select folder",v->{
            try{
                URI u=new URI(link.getText().toString().trim());
                if(!consent.isChecked()||!"https".equals(u.getScheme())||u.getHost()==null||u.getUserInfo()!=null||
                   !("/api/android".equals(u.getPath())||"/functions/v1/callscribe".equals(u.getPath()))||u.getQuery()!=null||u.getFragment()==null||!u.getFragment().matches("[a-f0-9]{64}"))
                    throw new Exception();
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),1);
            }catch(Exception e){status.setText("Check the connection key and consent box.");}
        });
        button("Import existing recordings", v->{
            if(!prefs.contains("folder")){status.setText("Connect a folder first.");return;}
            new AlertDialog.Builder(this).setTitle("Import older calls?")
              .setMessage("Upload all supported, unsent recordings in the selected folder for transcription? Continue only if everyone agreed.")
              .setNegativeButton("Cancel",null).setPositiveButton("Import",(dialog,which)->{
                prefs.edit().putBoolean("importOlder",true).putString("status","Checking existing recordings…").apply();
                refresh();runSync();
              }).show();
        });
        button("Check now",v->runSync());
        button("Stop sync and forget key",v->{
            getSystemService(JobScheduler.class).cancelAll();
            prefs.edit().clear().apply();
            for(UriPermission p:getContentResolver().getPersistedUriPermissions())
                getContentResolver().releasePersistableUriPermission(p.getUri(),Intent.FLAG_GRANT_READ_URI_PERMISSION);
            link.setText("");
            refresh();
        });
        text("Android schedules background checks about every 15 minutes and may delay them to save battery. Keep this screen open for faster checks. Files must be finished and unchanged before transfer.",14,0xff585970);
    }
    protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code!=1||result!=RESULT_OK||data==null)return;
        try{
            String key=link.getText().toString().trim();
            if(!key.matches("https://[^/#]+/(api/android|functions/v1/callscribe)#[0-9a-f]{64}"))throw new Exception();
            getContentResolver().takePersistableUriPermission(data.getData(),Intent.FLAG_GRANT_READ_URI_PERMISSION);
            for(UriPermission p:getContentResolver().getPersistedUriPermissions())
                if(!p.getUri().equals(data.getData()))getContentResolver().releasePersistableUriPermission(p.getUri(),Intent.FLAG_GRANT_READ_URI_PERMISSION);
            DeviceKey.save(prefs.edit().clear().putString("folder",data.getData().toString())
                .putLong("since",System.currentTimeMillis()).putString("status","Checking connection…"),key);
            link.setText("");
            getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(11,new ComponentName(this,Sync.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setPeriodic(900000).build());
            Sync.watch(this);
            runSync();
        }catch(Exception e){status.setText("Unable to connect. Paste the key again and choose an accessible folder.");}
    }
    protected void onResume(){super.onResume();prefs.registerOnSharedPreferenceChangeListener(listener);handler.post(poll);}
    protected void onPause(){prefs.unregisterOnSharedPreferenceChangeListener(listener);handler.removeCallbacks(poll);super.onPause();}
}
