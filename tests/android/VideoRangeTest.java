/** 直接运行 Android 编译出的 Kotlin 校验器，避免在 JS 侧复制协议判断。 */
public final class VideoRangeTest {
  private static void verify(String range, int status, String actual, boolean expected) {
    if (expo.modules.video.VideoRange.INSTANCE.valid(range, status, actual) != expected) {
      throw new AssertionError(range + " / " + status + " / " + actual);
    }
  }

  /** 覆盖普通请求、尾部截断、越界、错误偏移和整文件跳读。 */
  public static void main(String[] args) {
    verify(null, 200, null, true);
    verify("bytes=0-899", 200, null, true);
    verify("bytes=5000000-", 200, null, false);
    verify("bytes=20-59", 206, "bytes 20-59/100", true);
    verify("bytes=20-59", 206, "bytes 20-59/*", true);
    verify("bytes=20-59", 206, "bytes 20-49/50", true);
    verify("bytes=20-59", 206, "bytes 20-49/90", false);
    verify("bytes=20-59", 206, "bytes 20-99/100", false);
    verify("bytes=20-59", 206, "bytes 21-59/100", false);
    verify("bytes=20-59", 206, null, false);
    verify("bytes=20-", 206, "bytes 20-19/100", false);
    verify("bytes=20-", 206, "bytes 20-100/100", false);
    verify("bytes=20-", 416, "bytes */20", true);
    verify("bytes=20-", 503, null, true);
  }
}
