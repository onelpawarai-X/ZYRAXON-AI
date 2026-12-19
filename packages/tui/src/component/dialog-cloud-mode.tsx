// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { useKV } from "../context/kv"
import { CLOUD_MODES } from "../cloud/modes"

export function DialogCloudMode() {
  const dialog = useDialog()
  const kv = useKV()
  const current = () => String(kv.get("cloud.mode", "general") ?? "general")

  return (
    <DialogSelect
      title="Cloud mode"
      options={CLOUD_MODES.map((mode) => ({
        title: mode.name,
        description: mode.tier,
        category: "Modes",
        value: mode.id,
        onSelect: () => {
          kv.set("cloud.mode", mode.id)
          dialog.clear()
        },
      }))}
      current={current()}
    />
  )
}
