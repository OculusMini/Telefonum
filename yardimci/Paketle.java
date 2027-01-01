import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.zip.*;

/** classes.dex'i kaynak paketine ekler, imzalar ve imzayı doğrular: girdi.apk classes.dex imza.p12 parola cikti.apk */
public class Paketle {
    public static void main(String[] a) throws Exception {
        File birlesik = File.createTempFile("telefonum", ".apk");
        try (ZipFile z = new ZipFile(a[0]); ZipOutputStream o = new ZipOutputStream(new FileOutputStream(birlesik))) {
            for (ZipEntry e : Collections.list(z.entries())) {
                ZipEntry n = new ZipEntry(e.getName());
                n.setMethod(e.getMethod());
                // Android 11+ resources.arsc'nin sıkıştırılmamış olmasını şart koşar.
                if (e.getMethod() == ZipEntry.STORED) { n.setSize(e.getSize()); n.setCompressedSize(e.getSize()); n.setCrc(e.getCrc()); }
                o.putNextEntry(n);
                z.getInputStream(e).transferTo(o);
            }
            o.putNextEntry(new ZipEntry("classes.dex"));
            Files.copy(Path.of(a[1]), o);
        }
        KeyStore k = KeyStore.getInstance("PKCS12");
        try (InputStream i = new FileInputStream(a[2])) { k.load(i, a[3].toCharArray()); }
        String ad = k.aliases().nextElement();
        ApkSigner.SignerConfig s = new ApkSigner.SignerConfig.Builder("telefonum", (PrivateKey) k.getKey(ad, a[3].toCharArray()), List.of((X509Certificate) k.getCertificate(ad))).build();
        new ApkSigner.Builder(List.of(s)).setInputApk(birlesik).setOutputApk(new File(a[4])).setV1SigningEnabled(true).setV2SigningEnabled(true).setV3SigningEnabled(true).build().sign();
        birlesik.delete();
        ApkVerifier.Result r = new ApkVerifier.Builder(new File(a[4])).build().verify();
        if (!r.isVerified()) throw new Exception("İmza doğrulanamadı: " + r.getErrors());
    }
}
