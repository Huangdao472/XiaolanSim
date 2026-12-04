import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.huangdao.xiaolandispatcher",
  appName: "小蓝调度员",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#dbeeff",
    adjustMarginsForEdgeToEdge: "auto",
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#dbeeff",
    },
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      backgroundColor: "#dbeeff",
      androidSplashResourceName: "splash",
      showSpinner: false,
    },
  },
};

export default config;
