/** 双端 CNG 内测配置。变体隔离安装与链接，生产在授权前保持阻断。 */
import type { ExpoConfig } from 'expo/config'
const variant = process.env.APP_VARIANT ?? 'development'
if (!['development', 'preview'].includes(variant))
  throw Error('Production identity and content rights are pending')
const projectId = '0584c89e-ec73-4011-b710-db4ac107f604'
const id = 'app.funonline.' + variant
const config: ExpoConfig = {
  name: '随身画报',
  owner: 'jett93',
  slug: 'funonline',
  scheme: 'funonline-' + variant,
  version: '0.1.0',
  runtimeVersion: { policy: 'fingerprint' },
  updates: { enabled: false, url: 'https://u.expo.dev/' + projectId },
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#FCFAF5',
  ios: { bundleIdentifier: id },
  android: {
    package: id,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#F8EFDF',
    },
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_EXTERNAL_STORAGE',
    ],
  },
  plugins: [
    './plugins/withAndroidToolchain',
    'expo-router',
    'expo-sqlite',
    [
      'expo-audio',
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        enableBackgroundPlayback: false,
      },
    ],
    [
      'expo-media-library',
      {
        // 只新增照片，不需要浏览相册。
        photosPermission: false,
        savePhotosPermission: '将你选择的壁纸保存到相册。',
        granularPermissions: [],
      },
    ],
  ],
  extra: {
    variant,
    eas: { projectId },
  },
}
export default config
