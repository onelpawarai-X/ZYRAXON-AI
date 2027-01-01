// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface DeviceDescriptor {
  name: string
  userAgent: string
  viewport: { width: number; height: number }
  deviceScaleFactor: number
  isMobile: boolean
  hasTouch: boolean
  defaultBrowserType?: "chromium" | "firefox" | "webkit"
}

const chrome = (version: number) =>
  `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`

const safari = (ios: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${ios.replace(".", "_")} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${ios} Mobile/15E148 Safari/604.1`

const firefox = `Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0`

export const DEVICES: Record<string, DeviceDescriptor> = {
  "Desktop Chrome": { name: "Desktop Chrome", userAgent: chrome(131), viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, defaultBrowserType: "chromium" },
  "Desktop Chrome HiDPI": { name: "Desktop Chrome HiDPI", userAgent: chrome(131), viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false, defaultBrowserType: "chromium" },
  "Desktop Firefox": { name: "Desktop Firefox", userAgent: firefox, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, defaultBrowserType: "firefox" },
  "Desktop Safari": { name: "Desktop Safari", userAgent: safari("17.4"), viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, defaultBrowserType: "webkit" },
  "Pixel 7": { name: "Pixel 7", userAgent: `${chrome(131).replace("X11; Linux x86_64", "Linux; Android 14; Pixel 7")} Mobile Safari/537.36`, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" },
  "Pixel 7 landscape": { name: "Pixel 7 landscape", userAgent: `${chrome(131).replace("X11; Linux x86_64", "Linux; Android 14; Pixel 7")} Mobile Safari/537.36`, viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" },
  "iPhone 15": { name: "iPhone 15", userAgent: safari("17.4"), viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, defaultBrowserType: "webkit" },
  "iPhone 15 Pro Max": { name: "iPhone 15 Pro Max", userAgent: safari("17.4"), viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, defaultBrowserType: "webkit" },
  "iPad Pro 11": { name: "iPad Pro 11", userAgent: safari("17.4"), viewport: { width: 834, height: 1194 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, defaultBrowserType: "webkit" },
  "Galaxy Tab S9": { name: "Galaxy Tab S9", userAgent: `${chrome(131).replace("X11; Linux x86_64", "Linux; Android 14; SM-X710")} Safari/537.36`, viewport: { width: 800, height: 1280 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" },
}

export function device(name: string): DeviceDescriptor {
  const descriptor = DEVICES[name]
  if (!descriptor) throw new Error(`unknown device "${name}"; available: ${Object.keys(DEVICES).join(", ")}`)
  return { ...descriptor, viewport: { ...descriptor.viewport } }
}
