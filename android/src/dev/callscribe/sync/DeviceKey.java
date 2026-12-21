package dev.callscribe.sync;

import android.content.SharedPreferences;
import android.security.keystore.*;
import android.util.Base64;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

final class DeviceKey {
    static final String ALIAS = "callscribe.sync";
    static SecretKey secret() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS,null);
        KeyGenerator generator = KeyGenerator.getInstance("AES","AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build());
        return generator.generateKey();
    }
    static synchronized void save(SharedPreferences.Editor edit,String key) throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,secret());
        byte[] encrypted=cipher.doFinal(key.getBytes(UTF_8));
        if(!edit.remove("key").putString("iv",Base64.encodeToString(cipher.getIV(),2))
            .putString("sealed",Base64.encodeToString(encrypted,2)).commit()) throw new java.io.IOException();
    }
    static synchronized String read(SharedPreferences p) throws Exception {
        if(p.contains("key")) save(p.edit(),p.getString("key",""));
        if(!p.contains("sealed"))return null;
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,secret(),new GCMParameterSpec(128,Base64.decode(p.getString("iv",""),2)));
        return new String(cipher.doFinal(Base64.decode(p.getString("sealed",""),2)),UTF_8);
    }
}
