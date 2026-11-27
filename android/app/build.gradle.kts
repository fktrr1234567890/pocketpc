plugins {
    id("com.android.application")
}

android {
    namespace = "com.pocketpc.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pocketpc.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
        // 只保留 arm64 / armv7：运行 Windows 程序需要 ARM 转译层
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module")
    }
}

/**
 * 把仓库根目录的 web/ 原样同步到 assets/www，
 * 保证「一套界面，两种载体」：浏览器预览与 APK 完全一致。
 */
val syncWebAssets by tasks.registering(Copy::class) {
    from(rootProject.file("../web"))
    into(layout.projectDirectory.dir("src/main/assets/www"))
    doFirst { logger.lifecycle("sync web assets → src/main/assets/www") }
}

tasks.matching { it.name.startsWith("merge") && it.name.endsWith("Assets") }.configureEach {
    dependsOn(syncWebAssets)
}
tasks.matching { it.name.startsWith("package") }.configureEach {
    dependsOn(syncWebAssets)
}
