#!/usr/bin/env bash
# 一键快速打包 Android 独立可分发 APK（默认 APP_VARIANT=preview · Release 离线包，输出至 dist/apk/）
# 用法：
#   双击运行（macOS Finder）或在终端执行：
#     npm run android:apk              # 快速增量打包（已存在 preview 原生目录时直接 Gradle 增量编包）
#     npm run android:apk:clean        # 干净重建 android/ 原生目录后全量打包（改动原生依赖或图标时使用）
#     bash scripts/dev/打包Android安装包.command --debug   # 打包开发调试版 APK（需连 Metro）
#     bash scripts/dev/打包Android安装包.command --no-open # 打包完成后不自动弹出 Finder 窗口

source "$(cd "$(dirname "$0")" && pwd)/_env.sh"

ensure_deps

CLEAN=0
BUILD_KIND="preview"
AUTO_OPEN=1
PREPARE_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prepare-only)
      PREPARE_ONLY=1
      shift
      ;;
    --clean)
      CLEAN=1
      shift
      ;;
    --debug)
      BUILD_KIND="development"
      shift
      ;;
    --no-open)
      AUTO_OPEN=0
      shift
      ;;
    --help|-h)
      cat <<'EOF'
用法：bash scripts/dev/打包Android安装包.command [选项]

选项：
  --prepare-only  仅准备原生变体，不执行 Gradle 或归档
  --clean     清理 CMake 缓存并重新执行 expo prebuild --platform android --clean
  --debug     改为打包 development 调试版 APK（需要连接 Metro；默认打包 preview 独立离线 Release APK）
  --no-open   打包完成后不在 macOS Finder 中定位 APK 文件
EOF
      exit 0
      ;;
    *)
      log_err "不支持的参数：$1"
      pause_exit 1
      ;;
  esac
done

if [ "$BUILD_KIND" = "preview" ]; then
  EXPECTED_APP_ID="app.funonline.preview"
  GRADLE_TASK="assembleRelease"
  RAW_APK="android/app/build/outputs/apk/release/app-release.apk"
else
  EXPECTED_APP_ID="app.funonline.development"
  GRADLE_TASK="assembleDebug"
  RAW_APK="android/app/build/outputs/apk/debug/app-debug.apk"
fi

# 包名负责安装隔离，链接负责 Metro 唤起，两项必须对应同一变体。
android_variant_matches() {
  local gradle="$PROJECT_ROOT/android/app/build.gradle"
  local manifest="$PROJECT_ROOT/android/app/src/main/AndroidManifest.xml"
  # 即使变体没变，版本或插件配置变化后也要重新同步原生清单。
  [[ -f "$gradle" && -f "$manifest" && ! "$PROJECT_ROOT/app.config.ts" -nt "$gradle" ]] &&
    grep -Eq "^[[:space:]]*applicationId[[:space:]]+['\"]${EXPECTED_APP_ID//./[.]}['\"]" "$gradle" &&
    grep -Fq "android:scheme=\"funonline-$BUILD_KIND\"" "$manifest"
}

log_title "FunOnline · Android 原生工程（${BUILD_KIND}）"
if [ "$CLEAN" -eq 1 ] || ! android_variant_matches; then
  log_step "清理 expo-modules-core 潜在 CMake 缓存并按 ${BUILD_KIND} 变体生成 android/ 工程..."
  rm -rf node_modules/expo-modules-core/android/build node_modules/expo-modules-core/android/.cxx
  PREBUILD_FLAGS=(--platform android --no-install)
  if [ "$CLEAN" -eq 1 ]; then
    PREBUILD_FLAGS+=(--clean)
  fi
  APP_VARIANT="$BUILD_KIND" npx expo prebuild "${PREBUILD_FLAGS[@]}" || pause_exit $?
else
  log_step "Android 已匹配 ${EXPECTED_APP_ID}，复用当前原生工程。"
fi

if ! android_variant_matches; then
  log_err "Android 应用标识或链接与 ${EXPECTED_APP_ID} 不符，已停止构建。"
  exit 1
fi
if [ "$PREPARE_ONLY" -eq 1 ]; then
  exit 0
fi

# 预览 Release 包默认仅编译 arm64-v8a（覆盖主流真机与 Apple Silicon 模拟器，避免打入 70+ MB 模拟器 x86/x86_64 架构）；
# 如需自定义架构，可通过环境变量 ANDROID_ARCHS 覆盖（例如 ANDROID_ARCHS=arm64-v8a,armeabi-v7a）。
GRADLE_ARGS=("$GRADLE_TASK")
if [ "$BUILD_KIND" = "preview" ]; then
  SOURCE_DIGEST="$(python3 scripts/verify_distribution.py --source)"
  TARGET_ARCHS="${ANDROID_ARCHS:-arm64-v8a}"
  GRADLE_ARGS+=("-PreactNativeArchitectures=${TARGET_ARCHS}")
  log_step "正在执行 Gradle ${GRADLE_TASK}（APP_VARIANT=${BUILD_KIND} · ABI=${TARGET_ARCHS}）..."
else
  log_step "正在执行 Gradle ${GRADLE_TASK}（APP_VARIANT=${BUILD_KIND}）..."
fi
(
  cd "$PROJECT_ROOT/android"
  APP_VARIANT="$BUILD_KIND" ./gradlew "${GRADLE_ARGS[@]}"
) || pause_exit $?

if [ ! -f "$PROJECT_ROOT/$RAW_APK" ]; then
  log_err "编译完成但未找到 APK 产物：$RAW_APK"
  pause_exit 1
fi

# 归档至 git 忽略的 dist/apk/ 目录，附带时间戳与短提交哈希，并清理旧 APK 最多仅保留最新 1 份
OUT_DIR="$PROJECT_ROOT/dist/apk"
mkdir -p "$OUT_DIR"
STAMP="$(date '+%Y%m%d-%H%M')"
SHORT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'local')"
OUT_APK="$OUT_DIR/FunOnline-${BUILD_KIND}-${STAMP}-${SHORT_SHA}.apk"
cp "$PROJECT_ROOT/$RAW_APK" "$OUT_APK"

# 仅在新包复制成功后清理 dist/apk/ 中除最新包以外的旧 APK，防止本地构建产物持续膨胀
for old_apk in "$OUT_DIR"/*.apk; do
  [ -e "$old_apk" ] || continue
  [ "$old_apk" = "$OUT_APK" ] && continue
  rm -f "$old_apk"
done

if [ "$BUILD_KIND" = "preview" ]; then
  python3 scripts/verify_distribution.py --record "$SOURCE_DIGEST"
fi

APK_SIZE="$(du -h "$OUT_APK" | awk '{print $1}')"
APK_SHA256="$(shasum -a 256 "$OUT_APK" | awk '{print $1}')"

printf '\n\033[1;32m✔ Android APK 打包成功！\033[0m\n'
printf '  应用标识：%s（%s）\n' "$EXPECTED_APP_ID" "$BUILD_KIND"
printf '  文件大小：%s\n' "$APK_SIZE"
printf '  SHA-256 ：%s\n' "$APK_SHA256"
printf '  输出路径：%s\n' "$OUT_APK"
printf '  提示：该文件位于 dist/apk/（已被 .gitignore 忽略），分发请使用 scripts/publish_pgyer.py。\n'

if [ "$AUTO_OPEN" -eq 1 ] && [ "$(uname -s)" = "Darwin" ] && [[ -t 0 ]]; then
  open -R "$OUT_APK" >/dev/null 2>&1 || true
fi

pause_exit 0
