import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.bonitaa.crm"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bonitaa.crm"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "0.2.0"
        // CRM address the app opens on first start; it can be changed from the login page.
        buildConfigField("String", "DEFAULT_SERVER", "\"https://bonitaa.spirezen.tech\"")
    }

    // Release signing: android/keystore.properties (storeFile, storePassword, keyAlias, keyPassword), never committed.
    // Every future update must be signed with the same key.
    val ksFile = rootProject.file("keystore.properties")
    if (ksFile.exists()) {
        val ks = Properties().apply { ksFile.inputStream().use { load(it) } }
        signingConfigs.create("release") {
            storeFile = rootProject.file(ks.getProperty("storeFile"))
            storePassword = ks.getProperty("storePassword")
            keyAlias = ks.getProperty("keyAlias")
            keyPassword = ks.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            if (ksFile.exists()) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            manifestPlaceholders["cleartext"] = "false"
        }
        debug {
            // Debug builds may use plain http:// to reach a CRM running on a laptop.
            manifestPlaceholders["cleartext"] = "true"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
