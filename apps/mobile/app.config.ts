import { existsSync } from 'node:fs';

import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withGradleProperties, type ConfigPlugin } from 'expo/config-plugins';

import { BRAND } from '../../packages/shared/src/brand.ts';
import tr from './src/i18n/tr.json';

// The app's config (ROADMAP 8.1, ARCHITECTURE.md §9). Name and scheme come from the shared
// brand; colours from the design tokens. Icon and splash are placeholders until the
// brand is final.

/**
 * Native colours for the icon background and splash: PALETTE.payne and PALETTE.titanyum
 * (packages/tokens/src/colors.ts). Written out because the config loader cannot follow the
 * token files' extensionless imports; the brand file has none.
 */
const PAYNE = '#28303B';
const TITANYUM = '#FAFAF7';

/** Android application id. A development id until the store identity (Phase 10). */
const ANDROID_PACKAGE = process.env.ANDROID_APP_PACKAGE?.trim() || 'app.tuval.dev';

/** The EAS project and the Expo account that owns it (`eas init`, README). */
const EAS_PROJECT = { id: '312a83b9-bbfa-4102-8e31-ddf390e65ed9', owner: 'devrim16' };

/**
 * Google's iOS URL scheme (the iOS client id reversed). Android needs no plugin options:
 * the package name and signing key are registered with Google instead (README). The
 * plugin is added only once there is an iOS client, because it refuses to run without one.
 */
const GOOGLE_IOS_URL_SCHEME = process.env.GOOGLE_IOS_URL_SCHEME?.trim();

/**
 * Firebase's google-services.json, which Android pushes need (ROADMAP 8.8, README). It is
 * kept out of git: EAS hands it over as the file variable GOOGLE_SERVICES_JSON, a local
 * build reads ./google-services.json. Without it the app builds, but gets no push token.
 */
const GOOGLE_SERVICES_JSON =
  process.env.GOOGLE_SERVICES_JSON?.trim() ||
  (existsSync('./google-services.json') ? './google-services.json' : undefined);

/** One family per token family (FONT_FAMILIES.*.mobile), each face picked by weight. */
const family = (
  fontFamily: string,
  pkg: string,
  prefix: string,
  faces: { face: string; weight: number; style?: 'italic' }[],
) => ({
  fontFamily,
  fontDefinitions: faces.map(({ face, weight, style }) => ({
    path: `./node_modules/@expo-google-fonts/${pkg}/${face}/${prefix}_${face}.ttf`,
    weight,
    ...(style ? { style } : {}),
  })),
});

const androidFonts = [
  family('SchibstedGrotesk', 'schibsted-grotesk', 'SchibstedGrotesk', [
    { face: '400Regular', weight: 400 },
    { face: '500Medium', weight: 500 },
    { face: '600SemiBold', weight: 600 },
    { face: '700Bold', weight: 700 },
    { face: '800ExtraBold', weight: 800 },
  ]),
  family('Newsreader', 'newsreader', 'Newsreader', [
    { face: '400Regular', weight: 400 },
    { face: '400Regular_Italic', weight: 400, style: 'italic' },
    { face: '500Medium', weight: 500 },
    { face: '500Medium_Italic', weight: 500, style: 'italic' },
  ]),
  family('IBMPlexMono', 'ibm-plex-mono', 'IBMPlexMono', [
    { face: '400Regular', weight: 400 },
    { face: '500Medium', weight: 500 },
  ]),
];

/**
 * Android 8 (API 26) and up. VisionCamera reads frames through Nitro's HardwareBuffer
 * ArrayBuffers, which are compiled out below API 26 (ROADMAP 9.5).
 */
const ANDROID_MIN_SDK = 26;

/** Sets `android.minSdkVersion` in gradle.properties, which Expo's autolinking reads. */
const withAndroidMinSdk: ConfigPlugin<number> = (config, minSdk) =>
  withGradleProperties(config, (gradle) => {
    gradle.modResults = gradle.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'android.minSdkVersion'),
    );
    gradle.modResults.push({
      type: 'property',
      key: 'android.minSdkVersion',
      value: String(minSdk),
    });
    return gradle;
  });

export default ({ config }: ConfigContext): ExpoConfig =>
  withAndroidMinSdk(appConfig(config), ANDROID_MIN_SDK);

const appConfig = (config: ConfigContext['config']): ExpoConfig => ({
  ...config,
  name: BRAND.name,
  slug: 'tuval',
  scheme: BRAND.appScheme,
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  // Follows the phone; Ayarlar → Görünüm can pin light or dark (src/theme/scheme.ts).
  userInterfaceStyle: 'automatic',
  backgroundColor: TITANYUM,
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon.png',
      backgroundColor: PAYNE,
    },
    // The camera takes photos only; a library manifest would otherwise ask for the mic.
    blockedPermissions: ['android.permission.RECORD_AUDIO'],
    ...(GOOGLE_SERVICES_JSON ? { googleServicesFile: GOOGLE_SERVICES_JSON } : {}),
  },
  ios: {
    bundleIdentifier: ANDROID_PACKAGE,
    supportsTablet: true,
  },
  plugins: [
    'expo-router',
    'expo-dev-client',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 160,
        backgroundColor: PAYNE,
      },
    ],
    [
      'expo-font',
      {
        android: { fonts: androidFonts },
        // iOS takes family names from the files ("Schibsted Grotesk"); Phase 10 maps them.
        ios: {
          fonts: androidFonts.flatMap((entry) => entry.fontDefinitions.map((d) => d.path)),
        },
      },
    ],
    'expo-system-ui',
    // Immersive: the Android navigation bar stays hidden and a swipe from the bottom edge
    // shows it for a moment (set before JS starts, so it does not flash on launch).
    ['expo-navigation-bar', { hidden: true, style: 'dark' }],
    'expo-secure-store',
    'expo-web-browser',
    // Permission prompts in the app's words (tr.json); no microphone: photos only.
    [
      'expo-camera',
      {
        cameraPermission: tr.permissions.camera.replace('{app}', BRAND.name),
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: tr.permissions.photos.replace('{app}', BRAND.name),
        // Not `cameraPermission: false`: the plugin then strips CAMERA from the manifest,
        // expo-camera's included. The picker only opens the gallery, so it never asks.
        microphonePermission: false,
      },
    ],
    // Pushes (ROADMAP 8.8): the status-bar icon is the monochrome mark, tinted payne.
    [
      'expo-notifications',
      { icon: './assets/adaptive-icon.png', color: PAYNE, defaultChannel: 'default' },
    ],
    ...(GOOGLE_IOS_URL_SCHEME
      ? [
          [
            '@react-native-google-signin/google-signin',
            { iosUrlScheme: GOOGLE_IOS_URL_SCHEME },
          ] as [string, { iosUrlScheme: string }],
        ]
      : []),
  ],
  owner: EAS_PROJECT.owner,
  extra: { eas: { projectId: EAS_PROJECT.id } },
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
});
