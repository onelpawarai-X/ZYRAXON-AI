import { expect, test } from "bun:test"
import { selectTheme, selectThemeMode, supportsThemeMode, themeModes } from "@zyraxon-ai/theme/tui"
import { getzyraxonClassicTheme } from "../../../src/theme"

test("selects complete light and dark themes independently", () => {
  const light = selectTheme(getzyraxonClassicTheme(), "light")
  const dark = selectTheme(getzyraxonClassicTheme(), "dark")
  expect(selectTheme(getzyraxonClassicTheme())).toEqual(light)
  expect(light.hue).toEqual(getzyraxonClassicTheme().light.hue)
  expect(dark.text).toEqual(getzyraxonClassicTheme().base.text)
  expect(dark.hue).toEqual(getzyraxonClassicTheme().dark.hue)
  expect(selectThemeMode(getzyraxonClassicTheme(), "dark")).toEqual({ theme: dark, mode: "dark" })
})

test("selects the available mode when the requested mode is missing", () => {
  const lightOnly = { base: getzyraxonClassicTheme().base, light: getzyraxonClassicTheme().light } as const
  const darkOnly = { base: getzyraxonClassicTheme().base, dark: getzyraxonClassicTheme().dark } as const

  expect(themeModes(lightOnly)).toEqual(["light"])
  expect(themeModes(darkOnly)).toEqual(["dark"])
  expect(supportsThemeMode(lightOnly, "light")).toBeTrue()
  expect(supportsThemeMode(lightOnly, "dark")).toBeFalse()
  expect(selectThemeMode(lightOnly, "dark")).toEqual({ theme: selectTheme(getzyraxonClassicTheme(), "light"), mode: "light" })
  expect(selectThemeMode(darkOnly, "light")).toEqual({ theme: selectTheme(getzyraxonClassicTheme(), "dark"), mode: "dark" })
})
