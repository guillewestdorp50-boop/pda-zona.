package com.pdazona.explorador;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.asn1.x509.BasicConstraints;
import org.bouncycastle.asn1.x509.ExtendedKeyUsage;
import org.bouncycastle.asn1.x509.Extension;
import org.bouncycastle.asn1.x509.KeyPurposeId;
import org.bouncycastle.asn1.x509.KeyUsage;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.math.BigInteger;
import java.io.FileInputStream;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Date;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Software RSA identity for Android TV Remote v2.
 * The PKCS#12 is encrypted at rest with an AES key protected by Android Keystore.
 */
final class ControlSoftwareIdentity {
    private static final String FILE_NAME = "nexo-control-identity.p12.enc";
    private static final String WRAP_ALIAS = "nexo_control_identity_wrap_v1";
    private static final String P12_ALIAS = "nexo-control-client";
    private static final char[] PASSWORD = "NEXO-CONTROL-PKCS12-v1".toCharArray();
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    static final class Identity {
        final KeyStore keyStore;
        final X509Certificate certificate;
        Identity(KeyStore keyStore, X509Certificate certificate) {
            this.keyStore = keyStore;
            this.certificate = certificate;
        }
    }

    static char[] password() { return PASSWORD.clone(); }

    static synchronized Identity load(Context context) throws Exception {
        File file = new File(context.getNoBackupFilesDir(), FILE_NAME);
        if (!file.isFile()) {
            byte[] encoded = createPkcs12();
            writeEncrypted(context, file, encoded);
        }
        byte[] encoded = readEncrypted(context, file);
        KeyStore store = KeyStore.getInstance("PKCS12");
        store.load(new ByteArrayInputStream(encoded), PASSWORD);
        X509Certificate cert = (X509Certificate) store.getCertificate(P12_ALIAS);
        if (cert == null || store.getKey(P12_ALIAS, PASSWORD) == null)
            throw new IllegalStateException("La identidad segura de CONTROL está incompleta.");
        return new Identity(store, cert);
    }

    private static byte[] createPkcs12() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048, new SecureRandom());
        KeyPair pair = generator.generateKeyPair();

        String uniqueUnit = UUID.randomUUID().toString();
        X500Name subject = new X500Name("CN=NEXO Control,O=NEXO,OU=" + uniqueUnit);
        long now = System.currentTimeMillis();
        Date notBefore = new Date(now - 86400000L);
        Date notAfter = new Date(now + 315360000000L);
        BigInteger serial = new BigInteger(159, new SecureRandom()).add(BigInteger.ONE);
        BouncyCastleProvider provider = new BouncyCastleProvider();
        JcaX509v3CertificateBuilder builder = new JcaX509v3CertificateBuilder(
                subject, serial, notBefore, notAfter, subject, pair.getPublic());
        builder.addExtension(Extension.basicConstraints, true, new BasicConstraints(false));
        builder.addExtension(Extension.keyUsage, true,
                new KeyUsage(KeyUsage.digitalSignature | KeyUsage.keyEncipherment));
        builder.addExtension(Extension.extendedKeyUsage, false,
                new ExtendedKeyUsage(KeyPurposeId.id_kp_clientAuth));
        X509Certificate certificate = new JcaX509CertificateConverter()
                .setProvider(provider)
                .getCertificate(builder.build(new JcaContentSignerBuilder("SHA256withRSA")
                        .setProvider(provider).build(pair.getPrivate())));
        certificate.verify(pair.getPublic());

        KeyStore store = KeyStore.getInstance("PKCS12");
        store.load(null, PASSWORD);
        store.setKeyEntry(P12_ALIAS, pair.getPrivate(), PASSWORD,
                new java.security.cert.Certificate[]{certificate});
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        store.store(output, PASSWORD);
        return output.toByteArray();
    }

    private static SecretKey wrappingKey() throws Exception {
        KeyStore androidStore = KeyStore.getInstance("AndroidKeyStore");
        androidStore.load(null);
        if (!androidStore.containsAlias(WRAP_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(WRAP_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setRandomizedEncryptionRequired(true)
                    .build());
            generator.generateKey();
        }
        return (SecretKey) androidStore.getKey(WRAP_ALIAS, null);
    }

    private static void writeEncrypted(Context context, File target, byte[] plain) throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, wrappingKey());
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(plain);
        File temp = new File(target.getParentFile(), target.getName() + ".tmp");
        try (java.io.FileOutputStream output = new java.io.FileOutputStream(temp)) {
            output.write(iv);
            output.write(encrypted);
            output.getFD().sync();
        }
        if (target.exists() && !target.delete()) throw new IllegalStateException("No se pudo reemplazar la identidad cifrada.");
        if (!temp.renameTo(target)) throw new IllegalStateException("No se pudo guardar la identidad cifrada.");
    }

    private static byte[] readEncrypted(Context context, File file) throws Exception {
        byte[] all;
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            all = output.toByteArray();
        }
        if (all.length <= 12) throw new IllegalStateException("La identidad cifrada de CONTROL está dañada.");
        byte[] iv = java.util.Arrays.copyOfRange(all, 0, 12);
        byte[] encrypted = java.util.Arrays.copyOfRange(all, 12, all.length);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, wrappingKey(), new GCMParameterSpec(128, iv));
        return cipher.doFinal(encrypted);
    }
}
