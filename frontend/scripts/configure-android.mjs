import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const androidDir = path.join(frontendDir, 'android');

const pkg = JSON.parse(fs.readFileSync(path.join(frontendDir, 'package.json'), 'utf8'));
const refName = process.env.GITHUB_REF_NAME || '';
const versionName = refName.startsWith('v') ? refName.slice(1) : (pkg.version || '1.0.0');
const versionCode = Math.max(1, Number(process.env.GITHUB_RUN_NUMBER || 1));

// 1. Allow cleartext HTTP + ensure GPS/Location permissions in AndroidManifest.xml
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('usesCleartextTraffic')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="true"'
    );
  }
  const permissions = [
    '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
    '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
    '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
  ];
  const missing = permissions.filter((p) => !manifest.includes(p.match(/android:name="([^"]+)"/)?.[1] || ''));
  if (missing.length > 0) {
    manifest = manifest.replace('</manifest>', `    ${missing.join('\n    ')}\n</manifest>`);
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 2. Sync versionName, versionCode & release signing config in app/build.gradle
const gradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);

  if (!gradle.includes('signingConfigs')) {
    gradle = gradle.replace(
      /buildTypes\s*\{\s*release\s*\{[\s\S]*?\}\s*\}/,
      `signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                signingConfig signingConfigs.release
            }
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }`
    );
  }
  fs.writeFileSync(gradlePath, gradle, 'utf8');
}

// 3. Copy app launcher icon into mipmap folders
const iconSrc = path.join(frontendDir, 'public', 'icons', 'icon-512.png');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
if (fs.existsSync(iconSrc) && fs.existsSync(resDir)) {
  for (const entry of fs.readdirSync(resDir)) {
    if (!entry.startsWith('mipmap-')) continue;
    const dir = path.join(resDir, entry);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const target = path.join(dir, name);
      if (fs.existsSync(target)) {
        fs.copyFileSync(iconSrc, target);
      }
    }
  }
}

console.log(`[configure-android] configured versionName=${versionName}, versionCode=${versionCode}`);
